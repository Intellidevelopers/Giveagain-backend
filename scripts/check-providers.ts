import { providers } from "../src/config";
import { Redis } from "ioredis";
import { v2 as cloud } from "cloudinary";
async function probe(
  name: string,
  enabled: boolean,
  operation: () => Promise<unknown>,
) {
  if (!enabled) {
    console.log(name + " • not configured");
    process.exitCode = 1;
    return;
  }
  try {
    await operation();
    console.log(name + " • connected");
  } catch (e) {
    const code = (e as { code?: string }).code;
    console.error(
      name + " • failed",
      code && /^[A-Z_0-9]+$/.test(code)
        ? code
        : "Check credentials, TLS and network access.",
    );
    process.exitCode = 1;
  }
}
async function main() {
  await Promise.all([
    probe("Redis", !!providers.redis, async () => {
      const client = new Redis({
        ...providers.redis,
        lazyConnect: true,
        retryStrategy: () => null,
        maxRetriesPerRequest: 0,
        commandTimeout: 8000,
      });
      client.on("error", () => {});
      try {
        await client.connect();
        await client.ping();
      } finally {
        client.disconnect();
      }
    }),
    probe("SMTP", !!providers.transport, async () => {
      try {
        await providers.transport!.verify();
      } finally {
        providers.transport!.close();
      }
    }),
    probe("Cloudinary", !!providers.cloudinary, () =>
      cloud.api.ping({ timeout: 10000 }),
    ),
  ]);
}
void main();
