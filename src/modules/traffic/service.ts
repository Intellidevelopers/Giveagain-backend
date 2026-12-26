import mongoose, { Schema } from "mongoose";
import { createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { Request, Response } from "express";
import { z } from "zod";
import { cfg, prod } from "../../config";
import { check } from "../../core/contracts";
import { users } from "../accounts/models";
import { items, needs, campaigns } from "../catalog/models";

const day = 86400000;
const schema = new Schema(
  {
    visitor: String,
    page: String,
    listing: String,
    date: String,
    hits: Number,
    seen: { type: Date, expires: 90 * 86400 },
  },
  { versionKey: false },
);
schema.index({ date: 1, visitor: 1, page: 1, listing: 1 }, { unique: true });
export const traffic = mongoose.model("Traffic", schema, "traffic");
const sources = { donation: items, needs, campaigns };
const input = z
  .object({
    page: z.string().regex(/^[a-z-]{1,40}$/),
    listing: z.string().uuid().optional(),
  })
  .strict();

function fingerprint(req: Request) {
  const key = cfg.TRAFFIC_PROXY_SECRET;
  let ip = req.ip || "";
  if (key) {
    const stamp = req.get("x-visit-time") || "",
      address = req.get("x-visit-ip") || "";
    const signed = createHmac("sha256", key)
      .update(stamp + "|" + address + "|" + JSON.stringify(req.body))
      .digest();
    const supplied = Buffer.from(req.get("x-visit-signature") || "", "hex");
    check(
      isIP(address) &&
        Math.abs(Date.now() - Number(stamp)) < 60000 &&
        signed.length === supplied.length &&
        timingSafeEqual(signed, supplied),
      "Invalid visit signature",
      403,
    );
    ip = address;
  } else
    check(
      !prod && ["::1", "127.0.0.1", "::ffff:127.0.0.1"].includes(ip),
      "Traffic proxy is not configured",
      503,
    );
  return createHmac("sha256", cfg.JWT_SECRET)
    .update("traffic:" + ip.replace(/^::ffff:/, ""))
    .digest("hex");
}

export async function visit(req: Request, res: Response) {
  const visitor = fingerprint(req);
  const { page, listing = "" } = input.parse(req.body);
  const seen = new Date(),
    date = seen.toISOString().slice(0, 10);
  const record = () =>
    traffic.updateOne(
      { visitor, date, page, listing },
      { $inc: { hits: 1 }, $max: { seen } },
      { upsert: true },
    );
  if (!listing) {
    await record();
    res.json({ ok: true });
    return;
  }
  check(Object.hasOwn(sources, page), "Unknown listing type", 400);
  const repo = sources[page as keyof typeof sources];
  async function count() {
    return mongoose.connection.transaction(async () => {
      const row = await repo.get(listing);
      check(
        ["Available", "Reserved", "Completed"].includes(row.status) &&
          (await users.count({
            id: row.owner,
            status: "Active",
            ready: "yes",
          })),
        "Listing unavailable",
        404,
      );
      const first = (await record()).upsertedCount;
      const views = Number(row.views || 0) + first;
      if (first) await repo.update(listing, { views: String(views) });
      return views;
    });
  }
  let views;
  try {
    views = await count();
  } catch (e) {
    if ((e as { code?: number }).code !== 11000) throw e;
    views = await count();
  }
  res.json({ views });
}

export async function report(range: string) {
  const days = range === "30" ? 30 : 7;
  const dates = Array.from({ length: days }, (_, i) =>
    new Date(Date.now() - (days - i - 1) * day).toISOString().slice(0, 10),
  );
  const [stats] = await traffic.aggregate([
    { $match: { date: { $gte: dates[0] } } },
    {
      $facet: {
        daily: [
          {
            $group: {
              _id: { date: "$date", ip: "$visitor" },
              hits: { $sum: "$hits" },
            },
          },
          {
            $group: {
              _id: "$_id.date",
              unique: { $sum: 1 },
              hits: { $sum: "$hits" },
            },
          },
        ],
        unique: [{ $group: { _id: "$visitor" } }, { $count: "count" }],
        pages: [
          { $group: { _id: "$page", hits: { $sum: "$hits" } } },
          { $sort: { hits: -1, _id: 1 } },
          { $limit: 6 },
        ],
        recent: [
          {
            $group: {
              _id: "$visitor",
              seen: { $max: "$seen" },
              hits: { $sum: "$hits" },
            },
          },
          { $sort: { seen: -1 } },
          { $limit: 6 },
          {
            $project: {
              _id: 0,
              code: { $substrBytes: ["$_id", 0, 10] },
              seen: 1,
              hits: 1,
            },
          },
        ],
        listings: [{ $match: { listing: { $ne: "" } } }, { $count: "count" }],
      },
    },
  ]);
  return {
    daily: dates.map((date) => ({
      date,
      ...(stats.daily.find((d: { _id: string }) => d._id === date) || {
        hits: 0,
        unique: 0,
      }),
    })),
    unique: stats.unique[0]?.count || 0,
    listings: stats.listings[0]?.count || 0,
    pages: stats.pages,
    recent: stats.recent,
  };
}
