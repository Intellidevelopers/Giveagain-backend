import { Command, Context, Row, check, pick } from "../../core/contracts";
import { users } from "../accounts/models";
import { needs, campaigns } from "../catalog/models";
import { notify } from "../communications/notify";
import { upload } from "../media/service";
import { offers, requests, assignments, collections } from "./models";

const repo = (kind: string) => (kind === "need" ? needs : campaigns);
export const audience = (id: string) => ({
  $or: [{ owner: id }, { target: id }],
});
export async function privateOffer(uid: string, id: string) {
  const offer = await offers.one({ id, ...audience(uid) });
  check(uid && offer.id, "Offer unavailable", 404);
  return offer;
}
async function target(kind: string, id: string, donor: string, n: number) {
  check(["need", "campaign"].includes(kind), "Choose a need or campaign", 400);
  const row = await repo(kind).get(id);
  const org = await users.get(row.owner);
  check(
    org.role === "organization" &&
      org.verified === "Approved" &&
      org.status === "Active" &&
      org.id !== donor &&
      !(org.blocked || "").includes(donor),
    "Organization unavailable",
  );
  check(
    row.status === "Available" &&
      (!row.expiry || row.expiry >= new Date().toISOString().slice(0, 10)),
    "This collection has closed",
    409,
  );
  const left =
    Number(kind === "need" ? row.quantity : row.required) -
    Number(row.fulfilled || 0) -
    Number(row.reservedOffers || 0);
  check(
    Number.isSafeInteger(n) && n > 0 && n <= left,
    "Choose a quantity within the remaining goal",
    409,
  );
  return row;
}
export async function prepareOffer(ctx: Context, b: Row) {
  const row = await target(b.source, b.id, ctx.me.id, +b.quantity);
  check(
    ["New", "Like new", "Good", "Fair", "Needs repair"].includes(b.condition) &&
      ["Pickup", "Public meeting point", "Delivery"].includes(b.collection) &&
      b.title?.trim() &&
      b.title.length <= 120 &&
      (b.message || "").length <= 750,
    "Check the item and handover details",
    400,
  );
  check(
    !(await offers.count({
      parent: b.id,
      owner: ctx.me.id,
      status: "Pending",
    })),
    "You already have an open offer here",
    409,
  );
  const photos = (b.images || "").split("|");
  check(
    photos.length <= 4 &&
      photos.every((p) => p.startsWith("data:image/jpeg;base64,")),
    "Add one to four item photos",
    400,
  );
  const urls = [];
  for (const photo of photos)
    urls.push(await upload(ctx.me.id, photo, true, row.owner));
  b.images = urls.join("|");
  b.target = row.owner;
}
function resolve(status: "Accepted" | "Declined" | "Withdrawn"): Command {
  return async (ctx, b) => {
    const o = await privateOffer(ctx.me.id, b.id);
    const withdraw = status === "Withdrawn";
    check(
      ctx.me.id === (withdraw ? o.owner : o.target),
      "This action is unavailable",
    );
    check(o.status === "Pending", "Offer already resolved", 409);
    let requestId = "";
    if (status === "Accepted") {
      const row = await target(o.source, o.parent, o.owner, +o.quantity);
      check(
        row.owner === ctx.me.id &&
          (await users.get(o.owner)).status === "Active",
      );
      await repo(o.source).update(
        row.id,
        {
          reservedOffers: String(
            Number(row.reservedOffers || 0) + Number(o.quantity),
          ),
        },
        { status: "Available" },
      );
      const request = await requests.add(o.target, {
        parent: o.id,
        privateOffer: "yes",
        donor: o.owner,
        quantity: o.quantity,
        status: "Accepted",
        collection: o.collection,
        message: o.message,
        reason: o.title,
        use: o.forTitle,
      });
      requestId = request.id;
      const allocation = {
        parent: requestId,
        item: o.id,
        donor: o.owner,
        quantity: o.quantity,
      };
      await assignments.add(o.target, { ...allocation, status: "Assigned" });
      await collections.add(
        o.target,
        { ...allocation, status: "Pending", method: o.collection },
        requestId,
      );
    }
    await offers.update(o.id, { status, requestId }, { status: "Pending" });
    await notify(
      ctx,
      withdraw ? o.target : o.owner,
      "Offer " + status.toLowerCase() + " · " + o.title,
      "/offers/" + o.id,
      status === "Accepted"
        ? "offerAccepted"
        : status === "Declined"
          ? "offerDeclined"
          : "offerWithdrawn",
    );
    return { id: o.id, status, requestId };
  };
}
export const offerCommands: Record<string, Command> = {
  async offer(ctx, b) {
    const row = await target(b.source, b.id, ctx.me.id, +b.quantity);
    check(row.owner === b.target);
    await repo(b.source).update(
      row.id,
      { lastOffer: new Date().toISOString() },
      { status: "Available" },
    );
    const o = await offers.add(ctx.me.id, {
      ...pick(b, "source title images condition message collection quantity"),
      ...pick(row, "category city state"),
      target: row.owner,
      parent: row.id,
      forTitle: row.title,
      status: "Pending",
    });
    await notify(
      ctx,
      row.owner,
      "New offer for " + row.title,
      "/offers/" + o.id,
      "offer",
    );
    return { id: o.id };
  },
  acceptOffer: resolve("Accepted"),
  declineOffer: resolve("Declined"),
  withdrawOffer: resolve("Withdrawn"),
};
export async function completeOffer(o: Row) {
  const source = repo(o.source),
    row = await source.get(o.parent);
  await offers.update(o.id, { status: "Completed" }, { status: "Accepted" });
  await source.update(row.id, {
    reservedOffers: String(Number(row.reservedOffers) - Number(o.quantity)),
    fulfilled: String(Number(row.fulfilled || 0) + Number(o.quantity)),
  });
}
