import { privateOffer, completeOffer } from "./offers";
import { afterCommit } from "../accounts/mail";
import { Command, check, pick, success, Row } from "../../core/contracts";
import { requests, assignments, collections, reviews } from "./models";
import { items } from "../catalog/models";
import { users } from "../accounts/models";
import { notify } from "../communications/notify";
export async function participant(uid: string, id: string) {
  const r = await requests.get(id);
  check(r.owner === uid || r.donor === uid);
  return r;
}
export function allocation(quantity: number, allocated: number, n: number) {
  check(
    Number.isSafeInteger(n) && n > 0 && allocated + n <= quantity,
    "Insufficient quantity",
    409,
  );
  return allocated + n;
}
function decision(status: string): Command {
  return async (ctx, b) => {
    const uid = ctx.me.id,
      r = await participant(uid, b.id),
      donor = r.donor === uid,
      item = await items.get(r.parent);
    check(r.status === "Pending", "Request already resolved", 409);
    check(donor === (status !== "Cancelled"));
    const fields: Row = { status };
    if (status === "Accepted") {
      check(item.status === "Available", "Item is unavailable", 409);
      const total = allocation(+item.quantity, +item.allocated, +b.quantity),
        full = total === +item.quantity;
      fields.quantity = b.quantity;
      await items.update(
        item.id,
        { allocated: String(total), status: full ? "Reserved" : "Available" },
        { allocated: item.allocated, status: "Available" },
      );
      const base = {
        parent: r.id,
        donor: uid,
        item: item.id,
        quantity: b.quantity,
      };
      await assignments.add(r.owner, { ...base, status: "Assigned" });
      await collections.add(
        r.owner,
        { ...base, status: "Pending", method: item.collection },
        r.id,
      );
      if (full) {
        const others = {
          id: { $ne: r.id },
          parent: item.id,
          status: "Pending",
        };
        for (const other of await requests.list(others))
          await notify(
            ctx,
            other.owner,
            "Item allocated",
            "/requests/" + other.id,
            "declined",
          );
        await requests.bulk(others, { status: "Declined" });
      }
    }
    await requests.update(r.id, fields, { status: "Pending" });
    await notify(
      ctx,
      donor ? r.owner : r.donor,
      item.title + " · " + status,
      "/requests/" + r.id,
      status === "Accepted"
        ? "accepted"
        : status === "Declined"
          ? "declined"
          : "cancelled",
    );
    return { id: r.id, status };
  };
}
export const exchangeCommands: Record<string, Command> = {
  async request(ctx, b) {
    const { me } = ctx,
      item = await items.get(b.id);
    check(
      item.status === "Available" &&
        item.owner !== me.id &&
        (await users.get(item.owner)).status === "Active",
      "Item unavailable",
      409,
    );
    check(
      b.reason?.trim() && b.use?.trim() && b.collection?.trim(),
      "Complete the request",
      400,
    );
    await items.update(
      item.id,
      { lastRequest: new Date().toISOString() },
      { status: "Available" },
    );
    const row = await requests.add(me.id, {
      ...pick(b, "reason use collection message"),
      parent: item.id,
      donor: item.owner,
      status: "Pending",
    });
    await notify(
      ctx,
      item.owner,
      "New request for " + item.title,
      "/requests/" + row.id,
      "request",
    );
    return { id: row.id };
  },
  accept: decision("Accepted"),
  cancel: decision("Cancelled"),
  decline: decision("Declined"),
  async handover(ctx, b) {
    const r = await participant(ctx.me.id, b.id),
      donor = ctx.me.id === r.donor,
      t = r.privateOffer
        ? await privateOffer(ctx.me.id, r.parent)
        : await items.get(r.parent),
      collection = await collections.get(r.id);
    if (b.side) check(b.side === (donor ? "donor" : "recipient"));
    check(
      r.status === "Accepted" &&
        collection.status !== "Disputed" &&
        (r.privateOffer
          ? t.status === "Accepted"
          : ["Reserved", "Available"].includes(t.status)),
      "Handover unavailable",
      409,
    );
    const key = donor ? "given" : "received";
    check(!r[key], "Already confirmed", 409);
    const done = !!r[donor ? "received" : "given"],
      status = done ? "Completed" : "Accepted";
    await requests.update(r.id, { [key]: "yes", status });
    await collections.update(r.id, {
      [key]: "yes",
      status: done ? "Completed" : "Awaiting confirmation",
    });
    if (done) {
      await assignments.bulk({ parent: r.id }, { status: "Completed" });
      if (r.privateOffer) await completeOffer(t);
      else {
        const remaining = await requests.count({
          parent: t.id,
          status: "Accepted",
        });
        await items.update(t.id, {
          lastHandover: r.id,
          status:
            t.status === "Reserved" && !remaining ? "Completed" : t.status,
        });
      }
    }
    await notify(
      ctx,
      donor ? r.owner : r.donor,
      t.title + " · " + (done ? status : "Handover confirmed"),
      "/requests/" + r.id,
      done ? "completed" : "handover",
    );
    if (done && ctx.me.alerts !== "Off")
      afterCommit(ctx, {
        to: ctx.me.email,
        intent: "completed",
        detail: t.title,
        link: "/requests/" + r.id,
      });
    return { status };
  },
  async collection(ctx, b) {
    const r = await participant(ctx.me.id, b.id);
    check(r.status === "Accepted");
    const c = await collections.get(r.id);
    check(!c.received && !c.given && c.status !== "Disputed");
    await collections.update(r.id, {
      ...pick(b, "method scheduledAt location notes"),
      ...(b.scheduledAt ? { reminded: "" } : {}),
    });
    await notify(
      ctx,
      r.owner === ctx.me.id ? r.donor : r.owner,
      "Collection details updated",
      "/requests/" + r.id,
      "collection",
    );
    return { id: r.id };
  },
  async dispute(ctx, b) {
    const r = await participant(ctx.me.id, b.id);
    check(r.status === "Accepted" && b.reason?.trim());
    await collections.update(r.id, { status: "Disputed", reason: b.reason });
    await notify(
      ctx,
      r.owner === ctx.me.id ? r.donor : r.owner,
      "Collection disputed",
      "/requests/" + r.id,
      "dispute",
    );
    return success;
  },
  async review(ctx, b) {
    const { me } = ctx;
    const r = await participant(me.id, b.id);
    check(
      !r.privateOffer &&
        r.status === "Completed" &&
        /^[1-5]$/.test(b.rating) &&
        b.title?.trim(),
      "Complete your review",
      400,
    );
    const row = await reviews.add(me.id, {
      parent: r.id,
      target: r.owner === me.id ? r.donor : r.owner,
      status: "Published",
      ...pick(b, "title rating"),
    });
    await notify(ctx, row.target, "New review", "/requests/" + r.id, "review");
    return { id: row.id };
  },
  async editReview({ me }, b) {
    const t = await reviews.get(b.id);
    check(t.owner === me.id && t.status === "Published");
    if (b.remove === "yes") await reviews.update(t.id, { status: "Removed" });
    else {
      check(b.title?.trim() && /^[1-5]$/.test(b.rating));
      await reviews.update(t.id, pick(b, "title rating"));
    }
    return success;
  },
};
