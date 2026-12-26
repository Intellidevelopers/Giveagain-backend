// Build the web app and API first. Uses the disposable local replica-set harness.
const start = require("./harness.cjs"),
  { chromium } = require("../../Giveagain/node_modules/playwright"),
  { spawn } = require("child_process"),
  m = require("mongoose"),
  hash = require("bcryptjs").hash,
  uuid = require("node:crypto").randomUUID,
  assert = require("node:assert/strict");
const origin = "http://127.0.0.1:3164",
  password = uuid(),
  email = uuid() + "@example.invalid",
  id = uuid();
let h, b, web;
async function run() {
  h = await start();
  await m.connection.db.collection("users").insertOne({
    id,
    email,
    name: "Book Club",
    password: await hash(password, 10),
    verified: "Approved",
    date: new Date().toISOString(),
    role: "organization",
    kind: "user",
    ready: "yes",
    status: "Active",
    owner: "",
  });
  web = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      "3164",
    ],
    {
      cwd: "../Giveagain",
      env: { ...process.env, NODE_ENV: "production", API_ORIGIN: h.url },
      stdio: "inherit",
    },
  );
  for (let i = 0; i < 40; i++) {
    try {
      if ((await fetch(origin)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 350));
  }
  b = await chromium.launch({ channel: "chrome" });

  const db = m.connection.db,
    base = origin + "/api/v1",
    donor = uuid(),
    stranger = uuid(),
    date = new Date().toISOString();
  const accounts = [donor, stranger].map((id) => ({
    id,
    email: id + "@example.invalid",
    role: "individual",
    name: "Neighbor",
    kind: "user",
    owner: "",
    status: "Active",
    ready: "yes",
    date,
  }));
  for (const u of accounts)
    await db
      .collection("users")
      .insertOne({ ...u, password: await hash(password, 10) });
  async function page(email, width) {
    const p = await b.newPage({ viewport: { width, height: 830 } });
    p.setDefaultTimeout(22000);
    p.on("pageerror", (err) => console.log(err.message));
    p.on("response", (r) => {
      if (r.status() >= 400 && r.url().includes("/api/v1/"))
        console.log(r.status(), r.url());
    });
    if (email)
      assert.equal(
        (
          await p.request.post(base + "/auth/login", {
            data: { email, password },
          })
        ).status(),
        200,
      );
    return p;
  }
  const org = await page(email, 1360),
    d = await page(accounts[0].email, 375),
    s = await page(accounts[1].email, 390),
    guest = await page(null, 390);
  const checkWidth = async (p) =>
    assert.equal(
      await p.evaluate(() => document.documentElement.scrollWidth),
      p.viewportSize().width,
    );
  const btn = (p, name) => p.getByRole("button", { name, exact: true }).click();
  const json = async (p, path) => {
    const r = await p.request.get(base + path);
    assert.equal(r.status(), 200, path);
    return r.json();
  };
  for (const kind of ["need", "campaign"]) {
    const target = uuid(),
      title = "Reading club " + kind,
      slug = kind === "need" ? "organization-needs" : "campaigns";
    await db
      .collection(kind + "s")
      .insertOne({
        id: target,
        owner: id,
        kind,
        status: "Available",
        quantity: "3",
        required: "3",
        fulfilled: "0",
        allocated: "0",
        category: "Education",
        title,
        description: "Help us read",
        date,
      });
    await d.goto(origin + "/" + kind + "s/" + target);
    await d.getByText("Offer an item", { exact: true }).click();
    await d.fill('[name="title"]', "Private books");
    await d.selectOption("[name=condition]", "Good");
    await btn(d, "Increase quantity");
    await d.fill("textarea", "Our private offer");
    await d.setInputFiles("input[type=file]", "../Giveagain/public/32.png");
    await d.locator(".offer-photos img").waitFor();
    await checkWidth(d);
    const response = d.waitForResponse(
      (r) => r.url().endsWith("/offers") && r.request().method() === "POST",
    );
    await btn(d, "Send private offer");
    const result = await response;
    assert.equal(result.status(), 200);
    await d.waitForURL("**/offers/*");
    const offer = d.url().split("/").pop(),
      path = "/offers/" + offer;
    await d.getByText("Offer sent", { exact: true }).waitFor();
    await checkWidth(d);
    const record = await json(org, path);
    assert.equal(record.quantity, "2");
    assert.equal(record.target, id);
    assert.equal((await org.request.get(origin + record.images)).status(), 200);
    assert.equal(
      (await d.request.patch(base + path + "/accept", { data: {} })).status(),
      403,
    );
    for (const p of [s, guest]) {
      assert([401, 404].includes((await p.request.get(base + path)).status()));
      assert.equal((await p.request.get(origin + record.images)).status(), 403);
      assert(!JSON.stringify(await json(p, "/workspace")).includes(offer));
      assert.equal((await json(p, "/donations")).data.length, 0);
    }
    await org.goto(origin + "/offers");
    await org.locator('a[href="' + path + '"]').click();
    await btn(org, "Accept offer");
    await btn(org, "Confirm accept");
    await org.getByText("Open handover", { exact: false }).waitFor();
    const request = (await json(org, path)).requestId;
    assert(request);
    assert.equal(
      (await org.request.patch(base + path + "/accept", { data: {} })).status(),
      409,
    );
    assert.equal(
      (
        await s.request.get(base + "/conversations/" + request + "/messages")
      ).status(),
      403,
    );
    await org.goto(origin + "/messages/" + request);
    const input = org.getByPlaceholder(/Write a message/);
    await input.fill("Meet by the library");
    await input.press("Enter");
    await org
      .locator(".messenger article")
      .filter({ hasText: "Meet by the library" })
      .first()
      .waitFor();
    await d.goto(origin + "/messages/" + request);
    await d
      .locator(".messenger article")
      .filter({ hasText: "Meet by the library" })
      .first()
      .waitFor();
    for (const p of [d, org]) {
      await p.goto(origin + "/requests/" + request);
      await p.locator(".exchange-panel button").first().click();
      await p.locator(".decision input[type=checkbox]").check();
      const confirmation = p.waitForResponse((r) =>
        r.url().endsWith("/confirm"),
      );
      await p.locator(".decision button.black").click();
      assert.equal((await confirmation).status(), 200);
      assert.equal(
        (await json(p, "/" + slug + "/" + target)).fulfilled,
        p === d ? "0" : "2",
      );
    }
    assert.equal((await json(org, path)).status, "Completed");
    assert.equal(await db.collection("items").countDocuments(), 0);
    console.log(
      kind,
      "private file, offer, messaging, handover and fulfillment passed",
    );
    const data = {
      title: "One more",
      quantity: "1",
      condition: "Good",
      collection: "Pickup",
      images:
        "data:image/jpeg;base64," +
        (
          await require("sharp")("../Giveagain/public/32.png")
            .resize(80)
            .jpeg()
            .toBuffer()
        ).toString("base64"),
    };
    for (const action of ["withdraw", "decline"]) {
      const created = await d.request.post(
        base + "/" + slug + "/" + target + "/respond",
        { data },
      );
      assert.equal(created.status(), 200);
      const route =
        base + "/offers/" + (await created.json()).id + "/" + action;
      assert.equal(
        (
          await (action === "withdraw" ? d : org).request.patch(route, {
            data: {},
          })
        ).status(),
        200,
      );
    }
  }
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
