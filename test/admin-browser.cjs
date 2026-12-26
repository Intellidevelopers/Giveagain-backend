// Run from backend after building both apps. Uses only an isolated harness database.
const start = require("./harness.cjs"),
  { chromium } = require("../../Giveagain/node_modules/playwright"),
  { spawn } = require("child_process"),
  m = require("mongoose"),
  hash = require("bcryptjs").hash,
  uuid = require("crypto").randomUUID,
  assert = require("node:assert/strict");
const origin = "http://127.0.0.1:3159",
  password = uuid(),
  date = new Date().toISOString();
let h, b, web;
async function run() {
  h = await start();
  const db = m.connection.db;
  const pw = await hash(password, 10);
  const users = ["super_admin", "moderator", "staff", "individual"].map(
    (role, i) => ({
      id: uuid(),
      email: uuid() + "@example.invalid",
      name: ["Ada", "Kemi", "Sam", "John"][i],
      password: pw,
      date,
      role,
      kind: "user",
      ready: "yes",
      status: "Active",
      owner: "",
    }),
  );
  await db.collection("users").insertMany(users);
  const report = uuid(),
    contact = uuid();
  await db.collection("reports").insertOne({
    id: report,
    owner: users[3].id,
    date,
    status: "Open",
    kind: "report",
    title: "Example issue",
  });
  await db.collection("contacts").insertOne({
    id: contact,
    owner: "",
    date,
    status: "Open",
    kind: "contact",
    title: "Example enquiry",
  });
  web = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      "3159",
    ],
    {
      cwd: "../Giveagain admin",
      env: { ...process.env, NODE_ENV: "production", API_ORIGIN: h.url },
      stdio: "inherit",
    },
  );
  for (let i = 0; i < 30; i++) {
    try {
      if ((await fetch(origin)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  b = await chromium.launch({ channel: "chrome" });
  const pages = [];
  for (const [index, u] of users.entries()) {
    const width = [1360, 390, 320, 390][index],
      p = await b.newPage({ viewport: { width, height: 850 } });
    pages.push(p);
    p.setDefaultTimeout(14000);
    p.on("pageerror", (e) => console.log(e.message));
    await p.goto(origin);
    await p.locator("input[name=email]").fill(u.email);
    await p.locator("input[name=password]").fill(password);
    await p.getByRole("button", { name: "Sign in", exact: true }).click();
    if (index === 3) {
      await p.locator("form [role=alert]").waitFor();
      assert.equal(
        await (await p.request.get(origin + "/api/v1/admin/session")).json(),
        null,
      );
      continue;
    }
    await p.locator(".metrics").waitFor();
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
    const links = await p
      .locator("nav section a")
      .evaluateAll((links) => links.map((a) => a.hash.slice(1)));
    console.log("checked", u.role, links.length);
    assert.equal(links.length, [15, 10, 5][index]);
    for (const slug of links) {
      const r = await p.request.get(
        origin + "/api/v1/admin/" + (slug === "roles" ? "users" : slug),
      );
      assert.equal(r.status(), 200, slug);
      assert(Array.isArray((await r.json()).data));
    }
    if (index > 0) {
      assert.equal(
        (await p.request.get(origin + "/api/v1/admin/users")).status(),
        403,
      );
      assert.equal(
        (
          await p.request.post(origin + "/api/v1/admin/moderate", {
            data: {
              id: users[3].id,
              kind: "user",
              role: "super_admin",
              internal: "deny",
            },
          })
        ).status(),
        403,
      );
      await p.getByLabel("Open navigation").click();
      const slug = index === 1 ? "reports" : "contacts";
      await p.locator('nav a[href="#' + slug + '"]').click();
      await p.locator(".record").click();
      await p.locator("dialog select").selectOption("Resolved");
      await p.locator("dialog textarea").fill("Checked in test");
      await p.getByText("Save changes").click();
      await p.getByText("Changes saved").waitFor();
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
    }
  }
  const [root, mod, staff] = pages;
  const org = uuid(),
    item = uuid(),
    campaign = uuid();
  await db
    .collection("users")
    .insertOne({
      ...users[3],
      _id: undefined,
      email: uuid() + "@example.invalid",
      name: "Team",
      role: "organization",
      id: org,
      verified: "Pending",
    });
  for (const [id, kind] of [
    [item, "item"],
    [campaign, "campaign"],
  ])
    await db
      .collection(kind + "s")
      .insertOne({
        id,
        kind,
        owner: users[3].id,
        date,
        status: "Available",
        title: "Example",
      });
  async function call(p, method, path, body, expected = 200) {
    const result = await p.request.fetch(origin + "/api/v1/admin/" + path, {
      method,
      data: body,
    });
    assert.equal(result.status(), expected, method + " " + path);
    return result.json();
  }
  const update = (path, data) =>
    call(root, "PATCH", path, { ...data, internal: "Browser check" });
  await call(root, "GET", "reports/" + report);
  await update("reports/" + report, { status: "Investigating" });
  await call(root, "GET", "verifications/" + org);
  await update("verifications/" + org, { verified: "Approved" });
  await call(root, "GET", "users/" + users[3].id);
  await update("users/" + users[3].id + "/status", { status: "Active" });
  await update("organizations/" + org + "/status", { status: "Active" });
  await update("donations/" + item + "/moderation", { status: "Rejected" });
  await update("campaigns/" + campaign + "/moderation", { status: "Rejected" });
  const category = await call(root, "POST", "categories", {
    title: "Supplies",
  });
  await update("categories/" + category.id, { title: "Books" });
  await call(root, "DELETE", "categories/" + category.id, {});
  await call(root, "POST", "content", {
    title: "guide",
    description: "Example",
  });
  await update("settings", { title: "Support", description: "Example" });
  for (const p of [staff, mod]) {
    for (const slug of [
      "audit-logs",
      "content",
      "settings",
      "users/" + users[3].id,
    ])
      await call(p, "GET", slug, undefined, 403);
    await call(p, "POST", "categories", { title: "Denied" }, 403);
    await call(p, "PATCH", "settings", { title: "Denied" }, 403);
    await call(
      p,
      "PATCH",
      "users/" + users[3].id + "/status",
      { status: "Suspended", internal: "Denied" },
      403,
    );
  }
  for (const slug of [
    "reports",
    "requests",
    "verifications",
    "organizations",
    "reviews",
  ])
    await call(staff, "GET", slug, undefined, 403);
  console.log(
    "Admin detail, publishing, category lifecycle, status and permission checks passed",
  );
  const change = async (p, data) =>
    (
      await p.request.post(origin + "/api/v1/admin/moderate", {
        data: { internal: "test", ...data },
      })
    ).status();
  assert.equal(await change(staff, { id: report, status: "Open" }), 403);
  assert.equal(await change(root, { id: users[0].id, role: "staff" }), 403);
  assert.equal(await change(root, { id: users[2].id, role: "moderator" }), 200);
  assert.equal(
    (await staff.request.get(origin + "/api/v1/admin/session")).status(),
    401,
  );
  assert.equal(
    (
      await staff.request.post(origin + "/api/v1/auth/refresh", { data: {} })
    ).status(),
    401,
  );
  await root.locator('nav a[href="#roles"]').click();
  await root.getByText("John", { exact: true }).click();
  await root.locator("dialog select").selectOption("staff");
  await root.locator("dialog textarea").fill("Test provisioning");
  root.once("dialog", (d) => d.accept());
  await root.getByText("Save changes").click();
  await root.getByText("Changes saved").waitFor();
  assert.equal(
    (await db.collection("users").findOne({ id: users[3].id })).role,
    "staff",
  );
  await root.getByText("Sign out").click();
  await root.locator("input[name=email]").waitFor();
  console.log("Permissions, mobile updates, revocation and logout passed");
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await b?.close();
    web?.kill();
    await h?.close();
  });
