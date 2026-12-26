// Offline preview of the same HTML and PNG assets used by the delivery worker.
const { renderMail, intents } = require("../dist/modules/accounts/templates");
const { mkdir, writeFile } = require("node:fs/promises");
async function main() {
  const cards = [];
  for (const intent of intents) {
    const sample = await renderMail(
      {
        intent,
        to: "preview@example.invalid",
        code: ["verify", "reset"].includes(intent) ? "123456" : undefined,
      },
      "https://example.invalid",
    );
    const html = sample.html.replace(
      "cid:art@giveagain",
      "data:image/png;base64," +
        sample.attachments[0].content.toString("base64"),
    );
    cards.push(
      "<article><h2>" +
        intent +
        '</h2><iframe title="' +
        intent +
        '" sandbox srcdoc="' +
        html.replaceAll("&", "&amp;").replaceAll('"', "&quot;") +
        '"></iframe></article>',
    );
  }
  await mkdir("var", { recursive: true });
  await writeFile(
    "var/email-preview.html",
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GiveAgain email gallery</title><style>body{margin:2vw;background:#f4f7f5;color:#163e31;font:16px Arial,sans-serif}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,460px),1fr));gap:14px}h2{font-size:17px;text-transform:capitalize;padding-left:12px}iframe{width:100%;height:660px;border:none}</style><h1>GiveAgain · Email gallery</h1><main>${cards.join("")}</main></html>`,
  );
  console.log(cards.length, "templates rendered");
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
