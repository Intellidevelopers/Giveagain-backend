import { test, beforeAll, afterAll, expect } from "vitest";
import { createRequire } from "node:module";
import request from "supertest";
import { io } from "socket.io-client";
import sharp from "sharp";
const load = createRequire(import.meta.url);
const start = load("./harness.cjs");
type Harness = {
  url: string;
  code: (email: string) => string;
  close: () => Promise<void>;
};
let h: Harness;
const base = "/api/v1";
beforeAll(async () => {
  h = await start();
}, 60000);
afterAll(async () => {
  await h?.close();
});
async function member(name: string, org = false) {
  const a = request.agent(h.url),
    email = name + "@example.org",
    password = "GiveTogether-42";
  const reg = await a
    .post(base + "/auth/register" + (org ? "/organization" : ""))
    .send({ name, email, password, phone: "123456789", terms: "yes" })
    .expect(200);
  expect(reg.body.code).toBeUndefined();
  await a
    .post(base + "/auth/verify-email")
    .send({ email, code: h.code(email) })
    .expect(200);
  const login = await a
    .post(base + "/auth/login")
    .send({ email, password })
    .expect(200);
  const cookies = login.headers["set-cookie"] as unknown as string[];
  const image =
    "data:image/jpeg;base64," +
    (
      await sharp({
        create: { width: 20, height: 20, channels: 3, background: "green" },
      })
        .jpeg()
        .toBuffer()
    ).toString("base64");
  await a
    .post(base + "/onboarding/complete")
    .send({
      city: "Lagos",
      ...(org ? { documents: image, identification: "ABCD" } : {}),
    })
    .expect(200);
  return {
    a,
    image,
    cookie: cookies.map((x) => x.split(";")[0]).join("; "),
    id: (await a.get(base + "/auth/me")).body.id,
  };
}
test("allocation bounds", () => {
  const { allocation } = load("../dist/modules/exchanges/service");
  expect(allocation(10, 3, 4)).toBe(7);
  for (const n of [0, -1, 0.5, 8]) expect(() => allocation(10, 3, n)).toThrow();
});
test("permissions, refresh rotation, messages, concurrent allocation and reviews", async () => {
  const d = await member("donor"),
    r = await member("first"),
    b = await member("second");
  await request(h.url)
    .get(base + "/users/me")
    .expect(401);
  await b.a.get(base + "/admin/users").expect(403);
  await b.a
    .post(base + "/auth/refresh")
    .send({})
    .expect(200);
  await request(h.url)
    .post(base + "/auth/refresh")
    .set("Cookie", b.cookie)
    .send({})
    .expect(401);
  const socket = io(h.url, {
    extraHeaders: { Cookie: d.cookie },
    transports: ["websocket"],
    reconnection: false,
  });
  try {
    await new Promise<void>((resolve, reject) => {
      socket.once("connect", () => resolve());
      socket.once("connect_error", reject);
    });
    const notification = new Promise((resolve) =>
      socket.once("notification:new", resolve),
    );
    const listing = await d.a
      .post(base + "/donations")
      .send({
        title: "School bag",
        quantity: "1",
        city: "Ikeja",
        description: "Ready",
        collection: "Pickup",
        category: "Education",
        condition: "Good",
        images: d.image,
      })
      .expect(200);
    const body = {
      donationId: listing.body.id,
      reason: "School",
      use: "Books",
      collection: "Tomorrow",
    };
    const ids = [];
    for (const member of [r, b])
      ids.push(
        (
          await member.a
            .post(base + "/donation-requests")
            .send(body)
            .expect(200)
        ).body.id,
      );
    const firstNotice = (await notification) as { id: string };
    for (const id of [firstNotice.id, ""]) {
      const read = new Promise((resolve) =>
        socket.once("notification:read", resolve),
      );
      await d.a
        .patch(base + "/notifications/" + (id ? id + "/read" : "read-all"))
        .send({})
        .expect(200);
      expect(await read).toEqual({ id });
      expect(
        (await d.a.get(base + "/notifications/unread-count")).body.count,
      ).toBe(id ? 1 : 0);
    }
    await b.a.get(base + "/donation-requests/" + ids[0]).expect(403);
    const path = base + "/conversations/" + ids[0] + "/messages";
    for (let i = 0; i < 2; i++)
      await r.a
        .post(path)
        .send({ text: "Hello", clientId: "msg1" })
        .expect(200);
    expect((await d.a.get(path)).body.data).toHaveLength(1);
    const attempts = await Promise.all(
      ids.map((id) =>
        d.a
          .patch(base + "/donation-requests/" + id + "/accept")
          .send({ quantity: 1 }),
      ),
    );
    expect(attempts.map((x) => x.status).sort()).toEqual([200, 409]);
    const i = attempts.findIndex((x) => x.status === 200),
      recipient = [r, b][i],
      url = base + "/collections/" + ids[i];
    await recipient.a
      .post(url + "/confirm-donor")
      .send({})
      .expect(403);
    await d.a
      .post(url + "/confirm-donor")
      .send({})
      .expect(200);
    await recipient.a
      .post(url + "/confirm-recipient")
      .send({})
      .expect(200);
    const review = { title: "Great", rating: "5", requestId: ids[i] };
    await recipient.a
      .post(base + "/reviews")
      .send(review)
      .expect(200);
    await recipient.a
      .post(base + "/reviews")
      .send(review)
      .expect(409);
    const { testDeliveries } = load("../dist/modules/accounts/mail");
    const events = testDeliveries.map((x: { intent: string }) => x.intent);
    expect(events).toEqual(
      expect.arrayContaining([
        "verify",
        "verified",
        "login",
        "welcome",
        "request",
        "accepted",
        "declined",
        "message",
        "handover",
        "completed",
        "review",
      ]),
    );
    expect(events.filter((x: string) => x === "completed")).toHaveLength(2);
    expect(events.filter((x: string) => x === "message")).toHaveLength(1);
    expect(events.filter((x: string) => x === "review")).toHaveLength(1);
  } finally {
    socket.close();
  }
}, 60000);
test("organization verification and moderation", async () => {
  const org = await member("library", true),
    admin = await member("manager");
  const { users } = load("../dist/modules/accounts/models");
  await users.update(admin.id, { role: "admin" });
  const doc = (await org.a.get(base + "/users/me")).body.documents;
  await request(h.url).get(doc).expect(403);
  await admin.a.get(doc).expect(200);
  await admin.a
    .patch(base + "/admin/verifications/" + org.id)
    .send({ verified: "Approved", internal: "Verified documents" })
    .expect(200);
  expect((await org.a.get(base + "/organizations/me")).body.verified).toBe(
    "Approved",
  );
  await org.a
    .post(base + "/organization-needs")
    .send({ title: "Books", quantity: 10 })
    .expect(200);
  await admin.a
    .patch(base + "/admin/verifications/" + org.id)
    .send({ verified: "Rejected", internal: "Review again" })
    .expect(200);
  const { testDeliveries } = load("../dist/modules/accounts/mail");
  expect(
    testDeliveries
      .filter((x: { to: string }) => x.to === "library@example.org")
      .map((x: { intent: string }) => x.intent),
  ).toEqual(expect.arrayContaining(["approved", "rejected"]));
}, 60000);
test("scheduled expiry and reminders are idempotent", async () => {
  const { maintain } = load("../dist/maintenance");
  const { needs } = load("../dist/modules/catalog/models");
  const { users } = load("../dist/modules/accounts/models");
  const { notifications } = load("../dist/modules/communications/models");
  const { collections } = load("../dist/modules/exchanges/models");
  const user = await users.add("", {
    name: "Scheduler",
    email: "scheduler@example.org",
    password: "unused",
    status: "Active",
  });
  const recipient = await users.add("", {
    name: "Member",
    email: "other@example.org",
    password: "unused",
    status: "Active",
  });
  const need = await needs.add(user.id, {
    title: "Supplies",
    expiry: "2024-01-01",
    status: "Available",
  });
  await collections.add(recipient.id, {
    parent: "scheduled",
    donor: user.id,
    status: "Pending",
    scheduledAt: "2025-01-01T09:00:00.000Z",
  });
  for (let i = 0; i < 2; i++)
    await maintain(() => {}, new Date("2025-01-01T02:00:00Z"));
  expect((await needs.get(need.id)).status).toBe("Expired");
  expect(await notifications.count({ owner: user.id })).toBe(2);
}, 60000);
