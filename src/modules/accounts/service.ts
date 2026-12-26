import { afterCommit } from "./mail";
import {
  check,
  Command,
  pick,
  personal,
  success,
  Row,
} from "../../core/contracts";
import { users, sessions, teams } from "./models";
import { changePassword } from "./auth";
import { notify } from "../communications/notify";
export async function manages(uid: string, t: Row) {
  if (t.owner === uid) return true;
  const team = await teams.one({
    owner: t.owner,
    target: uid,
    status: "Accepted",
  });
  return (
    team.permission === "Coordinator" ||
    (team.permission === "Volunteer" && t.kind === "need")
  );
}
const permission = (v: string) => {
  check(
    ["Coordinator", "Volunteer", "Viewer"].includes(v),
    "Choose a permission",
    400,
  );
  return v;
};
export const accountCommands: Record<string, Command> = {
  password: changePassword,
  async profile(ctx, b) {
    const { me } = ctx;
    const fields = pick(b, personal),
      org = me.role === "organization";
    if (b.ready || me.ready) {
      const merged = { ...me, ...fields };
      check(
        merged.name?.trim() &&
          merged.city?.trim() &&
          (!org || (merged.documents && merged.identification)),
        "Complete your profile before submitting",
        400,
      );
      fields.ready = "yes";
      if (
        org &&
        (!me.verified ||
          [
            "name",
            "type",
            "documents",
            "identification",
            "representative",
          ].some((k) => k in fields && fields[k] !== me[k]) ||
          b.ready)
      )
        fields.verified = "Pending";
    }
    if (org && !me.slug)
      fields.slug =
        (fields.name || me.name).toLowerCase().replace(/[^a-z0-9]+/g, "-") +
        "-" +
        me.id.slice(0, 8);
    await users.update(me.id, fields);
    if (!me.ready && fields.ready)
      afterCommit(ctx, { to: me.email, intent: "welcome", link: "/dashboard" });
    return success;
  },
  async revoke({ me }, b) {
    check((await sessions.get(b.id)).owner === me.id);
    await sessions.remove({ id: b.id, owner: me.id });
    return success;
  },
  async deactivate({ me }, b) {
    await users.update(me.id, {
      status: b.delete === "yes" ? "Deletion requested" : "Inactive",
    });
    await sessions.remove({ owner: me.id });
    return success;
  },
  async respond(ctx, b) {
    const t = await teams.get(b.id);
    check(
      t.target === ctx.me.id && (t.status === "Invited" || b.title === "Leave"),
    );
    if (b.title === "Accept") await teams.update(t.id, { status: "Accepted" });
    else await teams.remove({ id: t.id });
    await notify(ctx, t.owner, ctx.me.name + " · " + b.title, "/team", "team");
    return success;
  },
  async invite(ctx, b) {
    const { me } = ctx,
      u = await users.one({
        email: b.email?.trim().toLowerCase(),
        status: "Active",
      });
    check(
      me.role === "organization" && u.id && u.id !== me.id,
      "Choose an existing member",
      400,
    );
    const row = await teams.add(me.id, {
      title: u.email,
      target: u.id,
      status: "Invited",
      permission: permission(b.permission),
    });
    await notify(
      ctx,
      u.id,
      "Team invitation from " + me.name,
      "/memberships",
      "team",
    );
    return { id: row.id };
  },
  async team({ me }, b) {
    const t = await teams.get(b.id);
    check(t.owner === me.id && me.role === "organization");
    if (b.permission)
      await teams.update(t.id, { permission: permission(b.permission) });
    else await teams.remove({ id: t.id });
    return success;
  },
};
