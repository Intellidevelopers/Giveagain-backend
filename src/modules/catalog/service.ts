import { Command, check, pick, success } from "../../core/contracts";
import { Repo } from "../../core/repository";
import { manages } from "../accounts/service";
import { users } from "../accounts/models";

import { items, needs, campaigns, updates, saved } from "./models";
import { requests } from "../exchanges/models";
function publish(repo: Repo): Command {
  return async (ctx, b) => {
    const { me } = ctx,
      existing = b.id ? await repo.get(b.id) : null;
    if (existing)
      check(
        existing.status === "Available" && (await manages(me.id, existing)),
      );
    if (repo !== items) {
      const owner = existing ? await users.get(existing.owner) : me;
      check(
        owner.role === "organization" && owner.verified === "Approved",
        "Organization approval required",
      );
    }
    const fields = pick(
      { ...existing, ...b },
      "title description category condition brand defects notes images quantity state city area collection priority expiry required fulfilled updates",
    );
    check(
      fields.title?.trim() &&
        Number.isInteger(+fields.quantity) &&
        +fields.quantity > 0 &&
        +fields.quantity <= 100000 &&
        +fields.quantity >= Number(existing?.allocated || 0),
      "Check title and quantity",
      400,
    );
    if (repo === items)
      check(
        fields.images &&
          fields.category &&
          fields.description?.trim() &&
          fields.condition &&
          fields.city &&
          fields.collection,
        "Complete the item details and add a photo",
        400,
      );
    if (repo === campaigns)
      check(
        +fields.required > 0 &&
          Number(fields.fulfilled || 0) >= 0 &&
          Number(fields.fulfilled || 0) <= +fields.required,
        "Invalid campaign goal",
        400,
      );
    if (repo !== items) {
      if (repo === needs) fields.fulfilled = existing?.fulfilled || "0";
      check(
        Number(repo === needs ? fields.quantity : fields.required) >=
          Number(fields.fulfilled || 0) + Number(existing?.reservedOffers || 0),
        "Goal is below the committed quantity",
        409,
      );
    }
    if (existing) {
      check(
        +fields.quantity > +existing.allocated,
        "Use a quantity above the number already allocated",
        409,
      );
      await repo.update(b.id, fields);
      return { id: b.id };
    }
    const row = await repo.add(me.id, {
      ...fields,

      allocated: "0",
      status: "Available",
    });
    return { id: row.id };
  };
}
function state(status: string): Command {
  return async ({ me }, b) => {
    const repo =
      b.kind === "need" ? needs : b.kind === "campaign" ? campaigns : items;
    const t = await repo.get(b.id);
    check(await manages(me.id, t));
    check(
      status === "Available"
        ? t.status === "Paused"
        : status === "Paused"
          ? t.status === "Available"
          : ["Paused", "Available"].includes(t.status),
      "Invalid listing transition",
      409,
    );
    if (status === "Withdrawn") {
      check(
        !(await requests.count({ parent: t.id, status: "Accepted" })),
        "Complete assigned handovers first",
        409,
      );
      await requests.bulk(
        { parent: t.id, status: "Pending" },
        { status: "Cancelled" },
      );
    }
    if (repo !== items && status === "Withdrawn")
      check(
        !Number(t.reservedOffers),
        "Complete accepted handovers first",
        409,
      );
    await repo.update(t.id, { status });
    return success;
  };
}
export const catalogCommands: Record<string, Command> = {
  item: publish(items),
  need: publish(needs),
  campaign: publish(campaigns),
  withdraw: state("Withdrawn"),
  pause: state("Paused"),
  resume: state("Available"),
  async campaignUpdate({ me }, b) {
    const t = await campaigns.get(b.id);
    check((await manages(me.id, t)) && b.title?.trim());
    const r = await updates.add(me.id, {
      parent: t.id,
      ...pick(b, "title description"),
    });
    await campaigns.update(t.id, { updates: b.title });
    return { id: r.id };
  },
  async save({ me }, b) {
    const t = await items.get(b.id),
      filter = { owner: me.id, parent: t.id };
    check(t.owner !== me.id);
    if (b.mode === "remove" || (!b.mode && (await saved.count(filter))))
      await saved.remove(filter);
    else if (!(await saved.count(filter)))
      await saved.add(me.id, { parent: t.id });
    return success;
  },
};
