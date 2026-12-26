import { test, expect } from "vitest";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { randomUUID, randomBytes } from "node:crypto";
import request from "supertest";
const load = createRequire(import.meta.url);

test("API registration and verification via a loopback SMTP inbox", async () => {
  let message = "";
  const smtp = createServer((socket) => {
    socket.setEncoding("utf8");
    socket.write("220 local test inbox\r\n");
    let pending = "",
      receiving = false;
    socket.on("data", (chunk) => {
      pending += chunk;
      while (pending.includes("\r\n")) {
        const index = pending.indexOf("\r\n");
        const line = pending.slice(0, index);
        pending = pending.slice(index + 2);
        if (receiving && line !== ".") {
          message += line + "\n";
          continue;
        }
        if (line === "DATA") {
          receiving = true;
          socket.write("354 send message\r\n");
          continue;
        }
        if (line === ".") receiving = false;
        if (line === "QUIT") {
          socket.end("221 closing\r\n");
          return;
        }
        socket.write("250 OK\r\n");
      }
    });
  });
  await new Promise<void>((resolve) => smtp.listen(0, "127.0.0.1", resolve));
  const addr = smtp.address();
  if (!addr || typeof addr === "string") throw Error("Missing test port");
  const name = "giveagain_smtp_test_" + randomUUID().replaceAll("-", "");
  Object.assign(process.env, {
    NODE_ENV: "test",
    FRONTEND_URL: "http://127.0.0.1:3124",
    MONGODB_URI: "mongodb://127.0.0.1:27124/" + name + "?replicaSet=giveagain",
    GMAIL_EMAIL: "sender@gmail.com",
    GMAIL_APP_PASSWORD: "test test test test",
    REDIS_URL: "",
    CLOUDINARY_URL: "",
    STORAGE_PROVIDER: "local",
    JWT_SECRET: randomBytes(48).toString("hex"),
    REFRESH_SECRET: randomBytes(48).toString("hex"),
  });
  const mongoose = load("mongoose");
  try {
    const { providers } = load("../dist/config");
    providers.transport = load("nodemailer").createTransport({
      host: "127.0.0.1",
      port: addr.port,
      secure: false,
    });
    const { connect } = load("../dist/database");
    await connect();
    const { createApp } = load("../dist/app");
    const api = request(createApp(() => {}));
    const email = "local@example.org";
    const result = await api
      .post("/api/v1/auth/register")
      .send({
        name: "Local",
        email,
        password: "Local-mail-test42",
        phone: "12345678",
        terms: "yes",
      })
      .expect(200);
    expect(result.body.code).toBeUndefined();
    const code = message.match(/code is (\d{6})/)?.[1];
    expect(code).toBeTruthy();
    expect(message).toContain("Content-Type: text/html");
    expect(message).toContain("Content-Type: image/png");
    expect(message).toContain("Content-ID: <art@giveagain>");
    await api
      .post("/api/v1/auth/verify-email")
      .send({ email, code })
      .expect(200);
    await expect
      .poll(() => message.includes("Your email is verified"))
      .toBe(true);
    message = "";
    await api.post("/api/v1/auth/forgot-password").send({ email }).expect(200);
    const resetCode = message.match(/code is (\d{6})/)?.[1];
    expect(resetCode).toBeTruthy();
    await api
      .post("/api/v1/auth/reset-password")
      .send({ email, code: resetCode, password: "New-test-password-94" })
      .expect(200);
    await expect
      .poll(() => message.includes("Your password has changed"))
      .toBe(true);
  } finally {
    smtp.close();
    if (mongoose.connection.name === name)
      await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
}, 90000);
