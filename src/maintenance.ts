import { flush } from "./modules/accounts/mail";
import mongoose from "mongoose";
import { Queue, Worker } from "bullmq";
import { connection } from "./modules/accounts/mail";
import { users } from "./modules/accounts/models";
import { campaigns, items, needs } from "./modules/catalog/models";
import { requests, collections } from "./modules/exchanges/models";
import { notify } from "./modules/communications/notify";
import { Context } from "./core/contracts";
import { Emit } from "./core/http";
import { log } from "./config";

export async function maintain(emit: Emit, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const tomorrow = new Date(now.getTime() + 86400000).toISOString();
  await users.bulk(
    {
      expires: { $lt: String(now.getTime()) },
      intent: { $in: ["verify", "reset"] },
    },
    { code: "", intent: "" },
  );
  for (const repo of [items, needs, campaigns]) {
    const due = {
      expiry: { $gt: "", $lt: today },
      status: { $in: ["Available", "Paused"] },
    };
    for (const row of await repo.list(due, 200)) {
      const batch = await mongoose.connection.transaction(async () => {
        const ctx: Context = { me: {}, sid: "", events: [] };
        const current = await repo.one({ ...due, id: row.id });
        if (!current.id) return ctx;
        if (repo === items) {
          if (await requests.count({ parent: row.id, status: "Accepted" }))
            return ctx;
          const pending = { parent: row.id, status: "Pending" };
          for (const r of await requests.list(pending))
            await notify(
              ctx,
              r.owner,
              "Listing expired · " + row.title,
              "/requests/" + r.id,
              "expired",
            );
          await requests.bulk(pending, { status: "Cancelled" });
        }
        await repo.update(row.id, { status: "Expired" });
        await notify(
          ctx,
          row.owner,
          "Listing expired · " + row.title,
          "/dashboard",
          "expired",
        );
        return ctx;
      });
      flush(batch);
      emit(batch.events);
    }
  }
  const upcoming = {
    status: "Pending",
    scheduledAt: { $gt: now.toISOString(), $lte: tomorrow },
    reminded: { $ne: "yes" },
  };
  for (const row of await collections.list(upcoming, 200)) {
    const batch = await mongoose.connection.transaction(async () => {
      const ctx: Context = { me: {}, sid: "", events: [] };
      if (!(await collections.count({ ...upcoming, id: row.id }))) return ctx;
      await collections.update(row.id, { reminded: "yes" });
      for (const uid of [row.owner, row.donor])
        await notify(
          ctx,
          uid,
          "Collection coming up · " + row.scheduledAt,
          "/requests/" + row.parent,
          "reminder",
        );
      return ctx;
    });
    flush(batch);
    emit(batch.events);
  }
}
export async function schedule(emit: Emit) {
  if (!connection) return async () => {};
  const queue = new Queue("maintenance", { connection });
  const worker = new Worker("maintenance", async () => maintain(emit), {
    connection,
  });
  worker.on("failed", (job) =>
    log.error({ id: job?.id }, "Maintenance failed"),
  );
  worker.on("error", () => log.error("Maintenance worker connection failed"));
  await queue.upsertJobScheduler(
    "expiry-and-reminders",
    { every: 300000 },
    {
      name: "maintain",
      opts: {
        attempts: 4,
        backoff: { type: "exponential", delay: 3000 },
        removeOnComplete: 50,
        removeOnFail: 100,
      },
    },
  );
  return async () => {
    await worker.close();
    await queue.close();
  };
}
