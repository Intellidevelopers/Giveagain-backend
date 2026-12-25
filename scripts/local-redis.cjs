const { spawn } = require("node:child_process");
const { mkdirSync } = require("node:fs");
const path = require("node:path");
require("dotenv/config");
const redis = new URL(process.env.REDIS_URL);
if (
  redis.hostname !== "127.0.0.1" ||
  redis.port !== "6412" ||
  redis.protocol !== "redis:" ||
  !/^[a-f0-9]{64}$/.test(redis.password)
)
  throw Error("This launcher only supports the local loopback REDIS_URL");
const executable =
  process.env.REDIS_BINARY ||
  (process.platform === "win32"
    ? path.resolve(
        "var/redis-test/Redis-8.12.2-Windows-x64-msys2/redis-server.exe",
      )
    : "redis-server");
mkdirSync("var/redis-local", { recursive: true });
const child = spawn(executable, ["-"], {
  cwd: "var/redis-local",
  windowsHide: true,
  stdio: ["pipe", "inherit", "inherit"],
});
child.stdin.end(
  [
    "bind 127.0.0.1",
    "port 6412",
    "protected-mode yes",
    "requirepass " + redis.password,
    "appendonly yes",
    "maxmemory-policy noeviction",
    "",
  ].join("\n"),
);
child.on("exit", (code) => (process.exitCode = code ?? 1));
