// Build the web app and API first. Uses the disposable local replica-set harness.
const start = require("./harness.cjs"),
  { chromium } = require("../../Giveagain/node_modules/playwright"),
  { spawn } = require("child_process"),
  m = require("mongoose"),
  hash = require("bcryptjs").hash,
  uuid = require("node:crypto").randomUUID,
  assert = require("node:assert/strict");
const origin = "http://127.0.0.1:3162",
  password = uuid(),
  email = uuid() + "@example.invalid",
  id = uuid();
let h, b, web;
async function run() {
  h = await start();
  await m.connection.db
    .collection("users")
    .insertOne({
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
      "3162",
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
  const p = await b.newPage({ viewport: { width: 390, height: 850 } });
  p.setDefaultTimeout(10000);
  p.on("pageerror", (e) => console.error(e.message));
  const login = await p.request.post(origin + "/api/v1/auth/login", {
    data: { email, password },
  });
  assert.equal(login.status(), 200);
  for (const kind of ["needs", "campaigns"]) {
    await p.goto(origin + "/organization-" + kind + "/new");
    const next = () =>
      p.getByRole("button", { name: "Continue", exact: true }).click();
    await p.fill("#title", "School books " + kind);
    await p.selectOption("#category", { index: 1 });
    await p.fill("#description", "Reading resources");
    await next();
    if (kind === "needs") await p.selectOption("#priority", { index: 1 });
    else await p.fill("#required", "20");
    await p.setInputFiles("input[type=file]", "../Giveagain/public/32.png");
    await p.locator("img[alt=Preview]").waitFor();
    await next();
    await p.fill("#state", "Lagos");
    await p.fill("#city", "Ikeja");
    await p.fill("#area", "Central");
    await p.fill("#expiry", "2032-12-01");
    await next();
    const response = p.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().endsWith(kind),
    );
    await p.getByRole("button", { name: "Submit", exact: true }).click();
    const result = await response;
    assert.equal(result.status(), 200);
    const listing = await m.connection.db
      .collection(kind)
      .findOne({ id: (await result.json()).id });
    assert.match(listing.images, /^\/api\/v1\/media\//);
    console.log(kind, "cover saved");
  }
  await p.goto(origin + "/impact");
  await p.locator(".impact-recent").waitFor();
  assert.equal(await p.locator(".impact-recent a").count(), 2);
  await p.locator(".org-check.approved").waitFor();
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  const guest = await b.newPage();
  guest.setDefaultTimeout(10000);
  await guest.goto(origin);
  await guest.locator("#community-needs").scrollIntoViewIfNeeded();
  for (const kind of ["needs", "campaigns"]) {
    const img = guest.locator('#community-needs a[href^="/' + kind + '/"] img');
    await img.scrollIntoViewIfNeeded();
    await guest.waitForFunction(
      (el) => el.naturalWidth > 0 && el.getBoundingClientRect().height > 0,
      await img.elementHandle(),
    );
    assert.match(await img.getAttribute("src"), /^\/api\/v1\/media\//);
  }
  await guest.goto(origin + "/organizations/" + id);
  await guest.locator(".org-check.approved").first().waitFor();
  console.log("Public covers, mobile impact and organization badges passed");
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
