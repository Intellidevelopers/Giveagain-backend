import { check, Command, success, pick } from "../../core/contracts";
import { participant } from "../exchanges/service";
import { users } from "../accounts/models";
import { contacts, messages, notifications } from "./models";
import { notify } from "./notify";
import { z } from "zod";
export const communicationCommands: Record<string, Command> = {
  async message(ctx, b) {
    const { me } = ctx,
      r = await participant(me.id, b.id),
      other = r.owner === me.id ? r.donor : r.owner;
    check(
      (b.text?.trim() || b.image) &&
        !me.blocked?.includes(other) &&
        !(await users.get(other)).blocked?.includes(me.id) &&
        !["Declined", "Cancelled"].includes(r.status),
      "Conversation unavailable",
    );
    if (b.clientId) {
      const old = await messages.one({
        parent: r.id,
        owner: me.id,
        clientId: b.clientId,
      });
      if (old.id) return { id: old.id };
    }
    const recent = await messages.count({
      parent: r.id,
      owner: me.id,
      date: { $gte: new Date(Date.now() - 300000).toISOString() },
    });
    const data = await messages.add(me.id, {
      ...pick(b, "text image clientId"),
      parent: r.id,
    });
    for (const to of [me.id, other])
      ctx.events.push({ to, name: "message:new", data });
    await notify(
      ctx,
      other,
      "Message from " + me.name,
      "/messages/" + r.id,
      recent ? false : "message",
    );
    return { id: data.id };
  },
  async seen(ctx, b) {
    const r = await participant(ctx.me.id, b.id),
      other = r.owner === ctx.me.id ? r.donor : r.owner;
    await messages.bulk(
      { parent: r.id, owner: other, read: { $ne: "yes" } },
      { read: "yes" },
    );
    ctx.events.push(
      { to: other, name: "message:read", data: { id: r.id } },
      { to: ctx.me.id, name: "message:seen", data: { id: r.id } },
      { to: other, name: "refresh", data: {} },
    );
    return success;
  },
  async block({ me }, b) {
    const r = await participant(me.id, b.id),
      other = r.owner === me.id ? r.donor : r.owner,
      set = new Set((me.blocked || "").split(",").filter(Boolean));
    if (set.has(other)) set.delete(other);
    else set.add(other);
    await users.update(me.id, { blocked: [...set].join(",") });
    return success;
  },
  async read({ me, events }, b) {
    await notifications.bulk(
      { owner: me.id, ...(b.id ? { id: b.id } : {}) },
      { read: "yes" },
    );
    events.push({
      to: me.id,
      name: "notification:read",
      data: { id: b.id || "" },
    });
    return success;
  },
  async dismiss({ me, events }, b) {
    await notifications.remove({ owner: me.id, id: b.id });
    events.push({ to: me.id, name: "refresh", data: {} });
    return success;
  },
  async contact(_, b) {
    await contacts.add("", {
      email: z.string().email().parse(b.email),
      title: b.message || "Newsletter subscription",
      status: "Open",
    });
    return success;
  },
};
