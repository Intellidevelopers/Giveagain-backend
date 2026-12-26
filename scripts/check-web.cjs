const { command, base } = require("../../Giveagain/components/api.ts");
const { routes } = require("../dist/core/routes");
const assert = require("node:assert/strict");
const calls = new Set();
const matches = (pattern, path) =>
  pattern.split("/").length === path.split("/").length &&
  pattern
    .split("/")
    .every((v, i) =>
      v.startsWith(":") ? path.split("/")[i] : v === path.split("/")[i],
    );
function verify(method, path) {
  const route = routes.find(
    (r) => r.method === method && matches(r.path, path),
  );
  assert(route, "Missing backend handler for " + method + " " + path);
  calls.add(method + " " + route.path);
}
global.fetch = async (url, options) => {
  verify(options.method, url.slice(base.length));
  return Response.json({});
};
async function main() {
  verify("GET", "/workspace");
  verify("GET", "/conversations/example/messages");
  for (const action of "register login logout forgot reset verify resend password revoke profile delete deactivate contact subscribe save request accept decline cancel handover review report message seen block read invite team respond offer acceptOffer declineOffer withdrawOffer".split(
    " ",
  ))
    await command(action, { id: "example" });
  for (const kind of ["item", "campaign", "need"]) {
    await command(kind, {});
    await command(kind, { id: "example", kind });
    await command("withdraw", { id: "example", kind });
  }
  await command("register", { role: "organization" });
  await command("read", {});
  verify("GET","/offers");verify("GET","/offers/example");
  await command("profile", { step: "1" });
  await command("profile", { ready: "yes" });
  await command("team", { id: "example", permission: "Viewer" });
  console.log("Web client mappings matched:", calls.size);
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
