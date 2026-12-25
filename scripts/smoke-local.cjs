// Only use loopback dependencies, temporary databases and isolated queue databases.
const { spawn } = require("node:child_process");
const { randomUUID, randomBytes } = require("node:crypto");
const { setTimeout: sleep } = require("node:timers/promises");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const { io } = require("socket.io-client");
const { Redis } = require("ioredis");
const { routes } = require("../dist/core/routes");
require("dotenv").config({ quiet: true });
const redis = new URL(process.env.REDIS_URL);
assert(
  redis.hostname === "127.0.0.1" && redis.port === "6412",
  "Run npm run redis:local first",
);
const key = () => randomBytes(48).toString("hex");
async function smoke(prod) {
  const mode = prod ? "production" : "development",
    port = prod ? 43126 : 43125;
  const dbName = "giveagain_smoke_" + randomUUID().replaceAll("-", "");
  const uri = "mongodb://127.0.0.1:27124/" + dbName + "?replicaSet=giveagain";
  const origin = prod ? "https://localhost:3124" : "http://127.0.0.1:3124";
  const base = "http://127.0.0.1:" + port;
  redis.pathname = prod ? "/14" : "/13";
  const queue = new Redis(redis.href, { maxRetriesPerRequest: 1 });
  let child, socket;
  try {
    assert.equal(await queue.ping(), "PONG");
    assert.equal(
      await queue.dbsize(),
      0,
      "Use an empty isolated Redis database",
    );
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    const email = "member@example.invalid",
      password = "isolated-test-password";
    const id = randomUUID();
    await mongoose.connection.db
      .collection("users")
      .insertOne({
        id,
        email,
        password: await bcrypt.hash(password, 10),
        role: "individual",
        ready: "yes",
        name: "Local test",
        kind: "user",
        status: "Active",
        date: new Date().toISOString(),
      });
    const args = prod
      ? ["dist/production.js"]
      : ["--import", "tsx", "src/development.ts"];
    child = spawn(process.execPath, args, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        LOG_LEVEL: "info",
        PORT: String(port),
        NODE_ENV: prod ? "development" : "production",
        FRONTEND_URL: origin,
        REDIS_URL: redis.href,
        MONGODB_URI: uri,
        JWT_SECRET: key(),
        REFRESH_SECRET: key(),
        GMAIL_EMAIL: prod ? "noreply@example.invalid" : "",
        GMAIL_APP_PASSWORD: prod ? key().slice(0, 16) : "",
        STORAGE_PROVIDER: prod ? "cloudinary" : "local",
        CLOUDINARY_URL: "",
        CLOUDINARY_CLOUD_NAME: prod ? "local-test" : "",
        CLOUDINARY_API_KEY: prod ? key() : "",
        CLOUDINARY_API_SECRET: prod ? key() : "",
      },
    });
    let logs = "";
    child.stdout.on("data", (chunk) => (logs += chunk));
    child.stderr.on("data", (chunk) => (logs += chunk));
    for (let i = 0; i < 180 && !logs.includes("GiveAgain API ready"); i++) {
      if (child.exitCode !== null)
        throw Error(
          mode +
            " startup failed: " +
            logs.slice(-500).replaceAll(redis.password, "***"),
        );
      await sleep(500);
    }
    assert(
      logs.includes('"production":' + prod),
      "Wrong server mode or startup timed out",
    );
    for (const path of ["/health", "/ready"])
      assert.equal((await fetch(base + path)).status, 200);
    const paths = [
      ...routes,
      { path: "/media/:id", method: "GET", access: "public" },
    ];
    for (const route of paths) {
      const path = route.path.replace(/:[a-zA-Z]+/g, "missing-id");
      const r = await fetch(base + "/api/v1" + path, {
        method: route.method,
        headers: { origin, "Content-Type": "application/json" },
        body: route.method === "GET" ? undefined : "{}",
      });
      const value = await r.json();
      assert(
        r.status < 500 && r.status !== 429 && value.error !== "Route not found",
        route.method + " " + path + " " + r.status,
      );
      if (route.access !== "public") assert.equal(r.status, 401, path);
    }
    const login = await fetch(base + "/api/v1/auth/login", {
      method: "POST",
      headers: { origin, "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(login.status, 200);
    const cookies = login.headers.getSetCookie();
    assert.equal(cookies.length, 2);
    assert(
      cookies.every(
        (c) => c.includes("HttpOnly") && c.includes("; Secure") === prod,
      ),
    );
    const cookie = cookies.map((x) => x.split(";")[0]).join("; ");
    const auth = await fetch(base + "/api/v1/workspace", {
      headers: { origin, cookie },
    });
    assert.equal((await auth.json()).me.id, id);
    socket = io(base, {
      extraHeaders: { Cookie: cookie, Origin: origin },
      transports: ["websocket"],
      reconnection: false,
      timeout: 15000,
    });
    await new Promise((resolve, reject) => {
      socket.once("connect", resolve);
      socket.once("connect_error", reject);
    });
    assert.equal(
      (
        await fetch(base + "/api/v1/admin/dashboard", {
          headers: { origin, cookie },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(base + "/api/v1/workspace", {
          headers: { origin: "https://other.invalid" },
        })
      ).status,
      403,
    );
    assert((await queue.dbsize()) > 0);
    console.log(
      mode,
      paths.length,
      "HTTP routes matched, access gates, login, cookies, workspace, Redis/BullMQ and Socket.IO passed",
    );
  } finally {
    socket?.close();
    if (child && child.exitCode === null) {
      const exit = once(child, "exit");
      child.kill();
      await exit;
    }
    if (mongoose.connection.name === dbName)
      await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    if (child) {
      const keys = await queue.keys("bull:*");
      if (keys.length) await queue.del(...keys);
    }
    queue.disconnect();
  }
}
smoke(false)
  .then(() => smoke(true))
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
