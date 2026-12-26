import { allowChange, level } from "./access";
import { Command, pick, check, success, Row } from "../../core/contracts";
import { Repo } from "../../core/repository";
import { users, sessions } from "../accounts/models";
import { contacts } from "../communications/models";
import { items, needs, campaigns } from "../catalog/models";
import { requests, reviews } from "../exchanges/models";
import { reports, categories, settings, content, audits } from "./models";
import { notify } from "../communications/notify";
const targets = [
  users,
  items,
  needs,
  campaigns,
  requests,
  reviews,
  reports,
  contacts,
  categories,
  content,
  settings,
];
async function find(id: string, kind?: string) {
  for (const repo of targets) {
    if (kind && repo.kind !== kind) continue;
    const row = await repo.one({ id });
    if (row.id) return { row, repo };
  }
  throw new Error("Missing moderation target");
}
const states: Record<string, string[]> = {
  user: ["Active", "Suspended", "Inactive", "Deletion requested"],
  report: ["Open", "Investigating", "Resolved"],
  contact: ["Open", "Investigating", "Resolved"],
  review: ["Published", "Removed"],
  request: ["Declined", "Cancelled"],
};
function publish(repo: Repo): Command {
  return async ({ me }, b) => {
    check(level(me.role) === "super_admin");
    check(b.title?.trim() || b.remove, "A title is required", 400);
    const fields = {
      ...pick(b, "title description"),
      status: b.remove ? "Removed" : "Published",
    };
    if (b.id) await repo.update(b.id, fields);
    const id = b.id || (await repo.add(me.id, fields)).id;
    await audits.add(me.id, {
      title: repo.kind + " " + id,
      description: fields.status,
    });
    return { id };
  };
}
export const adminCommands: Record<string, Command> = {
  category: publish(categories),
  content: publish(content),
  setting: publish(settings),
  async report(ctx, b) {
    check(b.title?.trim() && b.category, "Describe the issue", 400);
    const { row } = await find(b.id);
    check(
      ["user", "item", "campaign", "need", "request", "review"].includes(
        row.kind,
      ),
    );
    if (row.kind === "request")
      check([row.owner, row.donor].includes(ctx.me.id));
    const r = await reports.add(ctx.me.id, {
      parent: b.id,
      ...pick(b, "title category"),
      status: "Open",
    });
    return { id: r.id };
  },
  async moderate(ctx, b) {
    const { me } = ctx;
    check(
      b.id !== me.id && b.internal?.trim(),
      "Admin privileges and a reason are required",
    );
    const { row, repo } = await find(b.id, b.kind);
    check(!row.privateOffer);
    allowChange(me.role, row, b);
    const fields: Row = pick(b, "internal");
    if (b.status) {
      check(
        (states[row.kind] || ["Available", "Rejected", "Removed"]).includes(
          b.status,
        ),
        "Invalid status",
        400,
      );
      if (repo === requests) check(row.status === "Pending");
      if (repo === items) {
        check(
          !(await requests.count({ parent: row.id, status: "Accepted" })),
          "Resolve open handovers first",
          409,
        );
        if (b.status === "Available") check(+row.allocated < +row.quantity);
      }
      if (repo === users) {
        check(
          row.status !== "Pending" || b.status !== "Active",
          "Verify email first",
          409,
        );
        if (b.status !== "Active") await sessions.remove({ owner: row.id });
      }
      fields.status = b.status;
    }
    if (b.role) {
      await sessions.remove({ owner: row.id });
      fields.role = b.role;
    }
    if (b.verified) {
      check(
        repo === users &&
          row.role === "organization" &&
          [
            "Approved",
            "Pending",
            "Rejected",
            "More information needed",
          ].includes(b.verified),
      );
      fields.verified = b.verified;
    }
    if (b.featured) {
      check(["Yes", "No"].includes(b.featured));
      fields.featured = b.featured;
    }
    await repo.update(row.id, fields);
    await audits.add(me.id, {
      title: "moderate " + row.id,
      description: JSON.stringify(fields),
    });
    await notify(
      ctx,
      repo === users ? row.id : row.owner,
      "Account update · " + (b.status || b.verified || b.role || "Reviewed"),
      b.verified && b.verified !== "Approved" ? "/profile" : "/dashboard",
      b.verified === "Approved"
        ? "approved"
        : b.verified === "Rejected"
          ? "rejected"
          : b.verified
            ? "verification"
            : "activity",
    );
    return success;
  },
};
