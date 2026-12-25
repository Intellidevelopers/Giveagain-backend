import { Queue, Worker } from "bullmq";
import { cfg, log, providers } from "../../config";

import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
type Mail = { to: string; code: string; intent: string };
export const testInbox = new Map<string, string>();
export const connection = providers.redis;
const transport = providers.transport;
async function deliver({ to, code, intent }: Mail) {
  const subject =
    intent === "reset"
      ? "Reset your GiveAgain password"
      : "Verify your GiveAgain email";
  const text = "Your GiveAgain code is " + code + ". It expires in 15 minutes.";
  if (transport) {
    await transport.sendMail({
      from: "GiveAgain <" + providers.smtp!.auth.user + ">",
      to,
      subject,
      text,
    });
    return;
  }
  if (cfg.NODE_ENV === "test") {
    testInbox.set(to, code);
    return;
  }
  await mkdir("var/mail", { recursive: true, mode: 0o700 });
  await writeFile(
    "var/mail/" + randomUUID() + ".json",
    JSON.stringify({ to, subject, text }),
    { mode: 0o600 },
  );
}
const queue = connection ? new Queue<Mail>("mail", { connection }) : null;
const worker = connection
  ? new Worker<Mail>(
      "mail",
      async (job) => {
        if (Date.now() - job.timestamp < 900000) await deliver(job.data);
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
export async function closeMail() {
  await worker?.close();
  await queue?.close();
}
