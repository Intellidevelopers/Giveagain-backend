import { Queue, Worker } from "bullmq";
import { cfg, log, providers } from "../../config";

import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { renderMail, type Mail } from "./templates";
import type { Context } from "../../core/contracts";
export const testDeliveries: Mail[] = [];
export const testInbox = new Map<string, string>();
export const connection = providers.redis;
const transport = providers.transport;
async function deliver(data: Mail) {
  const { to, code } = data;
  if (transport) {
    await transport.sendMail({
      from: "GiveAgain <" + providers.smtp!.auth.user + ">",
      to,
      ...(await renderMail(data, cfg.FRONTEND_URL[0])),
    });
    return;
  }
  if (cfg.NODE_ENV === "test") {
    testDeliveries.push(data);
    if (code) testInbox.set(to, code);
    return;
  }
  await mkdir("var/mail", { recursive: true, mode: 0o700 });
  await writeFile(
    "var/mail/" + randomUUID() + ".json",
    JSON.stringify({ to, ...(await renderMail(data, cfg.FRONTEND_URL[0])) }),
    { mode: 0o600 },
  );
}
// Keep legacy OTP-only workers from consuming activity jobs during a rolling release.
const channel = "giveagain-mail-v2";
const queue = connection ? new Queue<Mail>(channel, { connection }) : null;
const worker = connection
  ? new Worker<Mail>(
      channel,
      async (job) => {
        if (!job.data.code || Date.now() - job.timestamp < 900000)
          await deliver(job.data);
      },
      { connection },
    )
  : null;
worker?.on("failed", (job) =>
  log.error({ id: job?.id }, "Mail delivery failed"),
);
worker?.on("error", () => log.error("Mail worker connection failed"));
export async function send(data: Mail) {
  if (queue)
    await queue.add("send", data, {
      attempts: 4,
      backoff: { type: "exponential", delay: 3000 },
      removeOnComplete: true,
      removeOnFail: true,
    });
  else await deliver(data);
}
export function dispatch(data: Mail) {
  void send(data).catch(() =>
    log.error({ intent: data.intent }, "Unable to dispatch email"),
  );
}
export function afterCommit(ctx: Context, data: Mail) {
  (ctx.mail ??= []).push(data);
}
export function flush(ctx: Context) {
  for (const data of ctx.mail || []) dispatch(data);
  ctx.mail = [];
}
export async function closeMail() {
  await worker?.close();
  await queue?.close();
}
