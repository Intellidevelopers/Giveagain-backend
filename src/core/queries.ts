import { report as trafficReport } from "../modules/traffic/service";
import { audience, privateOffer } from "../modules/exchanges/offers";
import { offers } from "../modules/exchanges/models";
import { access } from "../modules/admin/access";
import { Context, Row, check, pick, safe, profile } from "./contracts";
import { users, sessions, teams } from "../modules/accounts/models";
import {
  items,
  campaigns,
  needs,
  saved,
  updates,
} from "../modules/catalog/models";
import {
  notifications,
  messages,
  contacts,
} from "../modules/communications/models";
import { reviews, requests, collections } from "../modules/exchanges/models";
import { participant } from "../modules/exchanges/service";
import {
  audits,
  categories,
  reports,
  settings,
  content,
} from "../modules/admin/models";
import { Query, Repo } from "./repository";
const publicUser = (u: Row) =>
  pick(
    u,
    "id slug role verified name photo " +
      (u.privacy === "Limited" ? "" : profile),
  );
const visible = (r: Row) => {
  const row = { ...r };
  delete row.internal;
  delete row.lastOffer;
  if (row.kind === "need" || row.kind === "campaign") {
    row.remaining = String(
      Math.max(
        0,
        Number(row.kind === "need" ? row.quantity : row.required) -
          Number(row.fulfilled || 0) -
          Number(row.reservedOffers || 0),
      ),
    );
  }
  delete row.reservedOffers;
  return row;
};
async function sessionList({ sid, me }: Context) {
  return (
    await sessions.list({ owner: me.id, expires: { $gt: new Date() } })
  ).map((s) => ({
    ...pick(s, "id owner kind date device"),
    current: s.id === sid ? "yes" : "",
  }));
}
const published = { status: "Published" };
const available = { status: { $in: ["Available", "Completed", "Reserved"] } };
async function workspace(ctx: Context, q: Row) {
  const { me } = ctx,
    uid = me.id,
    owner = { owner: uid };
  if (q.view === "auth") return { me: safe(me), rows: [], people: [] };
  const [people, related] = await Promise.all([
    users.list({ status: "Active", ready: "yes" }),
    uid ? requests.list({ $or: [owner, { donor: uid }] }) : [],
  ]);
  const active = people.map((x) => x.id);
  const catalog = {
    $or: [
      { ...available, owner: { $in: active } },
      ...(uid ? [owner, { id: { $in: related.map((x) => x.parent) } }] : []),
    ],
  };
  const publicFilter = published;
  const parts: Promise<Row[]>[] = [
    items.list(catalog),
    needs.list(catalog),
    campaigns.list(catalog),
    reviews.list(publicFilter),
    categories.list(publicFilter),
    content.list(publicFilter),
  ];
  if (uid) {
    parts.push(
      teams.list({ $or: [owner, { target: uid }] }),
      offers.list(audience(uid)),
      saved.list(owner),
      notifications.list(owner, 150),
      sessionList(ctx),
    );
    const ids = related
      .filter((r) => [r.owner, r.donor].includes(uid))
      .map((r) => r.id);
    if (ids.length) {
      const activeId = ids.includes(q.thread) ? q.thread : "";
      const other = ids.filter((id) => id !== activeId);
      if (activeId) parts.push(messages.list({ parent: activeId }, 31));
      parts.push(
        messages.latestByParent(other),
        messages.list({
          parent: { $in: other },
          owner: { $ne: uid },
          read: { $ne: "yes" },
        }),
      );
    }
  }

  const rows = [...related, ...(await Promise.all(parts)).flat()].sort((a, b) =>
    b.date.localeCompare(a.date),
  );
  return {
    me: safe(me),
    people: people.map(publicUser),
    rows: [...new Map(rows.map(visible).map((row) => [row.id, row])).values()],
  };
}
export async function read(
  ctx: Context,
  a: string,
  id: string,
  q: Row,
  admin: boolean,
) {
  const { me } = ctx,
    uid = me.id,
    owner = { owner: uid },
    page = Math.min(100000, Math.max(1, Math.floor(+q.page || 1))),
    limit = Math.max(1, Math.min(100, Math.floor(+q.limit || 30)));
  async function many(
    repo: Repo,
    filter: Query = {},
    map: (r: Row) => Row = admin ? (r) => r : visible,
  ) {
    if (admin) {
      if (q.recordId) filter.id = q.recordId;
      if (q.status)
        filter[a === "verifications" ? "verified" : "status"] = q.status;
      if (q.search) {
        const term = q.search
          .trim()
          .slice(0, 80)
          .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        filter.$or = [
          "title",
          "email",
          "name",
          "description",
          "id",
          "category",
          "message",
          "role",
          "owner",
        ].map((key) => ({ [key]: { $regex: term, $options: "i" } }));
      }
    }
    const [total, rows] = await Promise.all([
      repo.count(filter),
      repo.list(filter, limit, (page - 1) * limit),
    ]);
    const data = rows.map(map);
    if (admin && data.length && repo !== users) {
      const ids = [
        ...new Set(
          data.flatMap((r) => [r.owner, r.donor, r.target]).filter(Boolean),
        ),
      ];
      const parents = data.map((r) => r.parent).filter(Boolean);
      const [accounts, related] = await Promise.all([
        ids.length ? users.list({ id: { $in: ids } }) : [],
        parents.length && repo === requests
          ? items.list({ id: { $in: parents } })
          : [],
      ]);
      const people = new Map(accounts.map((u) => [u.id, u]));
      const listings = new Map(related.map((item) => [item.id, item]));
      for (const row of data) {
        const author = people.get(row.owner),
          item = listings.get(row.parent);
        if (author) {
          row.authorName = author.name || "Member";
          row.authorPhoto = author.photo || "";
        }
        if (row.donor) row.donorName = people.get(row.donor)?.name || "";
        if (row.target) row.recipientName = people.get(row.target)?.name || "";
        if (item) {
          row.itemTitle = item.title;
          row.itemImage = item.images?.split("|")[0] || "";
        }
      }
    }
    return {
      data,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    };
  }
  switch (a) {
    case "consoleSession":
      return { id: me.id, name: me.name, email: me.email, ...access(me.role) };
    case "contacts":
      return many(contacts);
    case "pages":
      return many(content);
    case "offers":
      return many(offers, audience(uid));
    case "offer":
      return privateOffer(uid, id);
    case "workspace":
      return workspace(ctx, q);
    case "me":
    case "onboarding":
      return safe(me);
    case "sessions":
      return sessionList(ctx);
    case "public": {
      const u = await users.one({
        $or: [{ id }, { slug: id }],
        status: "Active",
        ready: "yes",
      });
      check(u.id, "Member not found", 404);
      return publicUser(u);
    }
    case "users":
      return many(users, {}, safe);
    case "organizations":
      return many(
        users,
        admin
          ? { role: "organization" }
          : { role: "organization", status: "Active", ready: "yes" },
        admin ? safe : publicUser,
      );
    case "user":
    case "verification":
      return safe(await users.get(id));
    case "verifications":
      return many(
        users,
        { role: "organization", verified: { $exists: true } },
        safe,
      );
    case "team":
      return many(teams, owner);
    case "categories":
      return many(categories, admin ? {} : published);
    case "category": {
      const row = await categories.one({
        ...published,
        $or: [{ id }, { title: id }, { slug: id }],
      });
      check(row.id, "Category not found", 404);
      return visible(row);
    }
    case "ownItems":
      return many(items, owner);
    case "items":
    case "featured":
    case "needs":
    case "campaigns": {
      const repo =
        a === "needs" ? needs : a === "campaigns" ? campaigns : items;
      const filter: Query = admin
        ? {}
        : {
            status: "Available",
            owner: {
              $in: await users.ids({ status: "Active", ready: "yes" }),
            },
          };
      Object.assign(filter, pick(q, "category city state condition"));
      if (a === "featured") filter.featured = "Yes";
      if (!admin && q.search)
        filter.title = {
          $regex: q.search.slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
          $options: "i",
        };
      return many(repo, filter);
    }
    case "item":
    case "need":
    case "campaign": {
      const r = await (
        a === "need" ? needs : a === "campaign" ? campaigns : items
      ).get(id);
      check(
        uid === r.owner ||
          (["Available", "Reserved", "Completed"].includes(r.status) &&
            (await users.get(r.owner)).status === "Active"),
      );
      return visible(r);
    }
    case "updates":
      return many(updates, { parent: id });
    case "saved":
      return many(saved, owner);
    case "sent":
      return many(requests, owner);
    case "received":
      return many(requests, { donor: uid });
    case "incoming":
      return many(requests, { parent: id, donor: uid });
    case "requests":
      return many(requests, { privateOffer: { $ne: "yes" } });
    case "request":
      return visible(await participant(uid, id));
    case "collection":
      await participant(uid, id);
      return collections.get(id);
    case "conversations":
      return many(requests, { $or: [owner, { donor: uid }] });
    case "messages":
      await participant(uid, id);
      return many(messages, {
        parent: id,
        ...(q.before ? { date: { $lt: q.before } } : {}),
      });
    case "notifications":
      return many(notifications, owner);
    case "unread":
      return {
        count: await notifications.count({ ...owner, read: { $ne: "yes" } }),
      };
    case "reviews":
      return many(reviews, admin ? {} : { ...published, target: id });
    case "reports":
      return many(reports);
    case "report":
      return reports.get(id);
    case "audits":
      return many(audits);
    case "settings":
      return many(settings);
    case "traffic":
      return trafficReport(q.days);
    case "dashboard":
    case "activity":
    case "impact": {
      const f = admin ? {} : owner,
        scope = admin ? {} : { $or: [owner, { donor: uid }] };
      const [donations, handovers, received, open] = await Promise.all([
        items.count(f),
        requests.count({ ...scope, status: "Completed" }),
        requests.count(scope),
        items.count({ ...f, status: "Available" }),
      ]);
      return {
        donations,
        handovers,
        requests: received,
        available: open,
        ...(admin
          ? {
              users: await users.count(),
              contacts: await contacts.count({ status: "Open" }),
              verifications: await users.count({
                role: "organization",
                verified: "Pending",
              }),
              reports: await reports.count({ status: "Open" }),
            }
          : {}),
      };
    }
    default:
      throw Error("Unknown query");
  }
}
