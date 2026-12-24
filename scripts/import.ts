// Offline, read-only importer for the retired website database.
import { DatabaseSync } from "node:sqlite";
import mongoose from "mongoose";
import { connect, repositories } from "../src/database";
import { Row } from "../src/core/contracts";
import { storePhotos } from "../src/modules/media/service";
async function main() {
  if (!process.argv[2]) throw Error("Provide a read-only source file path");
  const src = new DatabaseSync(process.argv[2], { readOnly: true });
  const rows = src
    .prepare("SELECT value FROM records")
    .all()
    .map((r) => JSON.parse(String(r.value)) as Row);
  src.close();
  await connect();
  let imported = 0;
  for (const row of rows) {
    if (row.kind === "session") continue;
    const repo = repositories.find((r) => r.kind === row.kind);
    if (!repo) throw Error("Unsupported legacy type: " + row.kind);
    if ((await repo.one({ id: row.id })).id) continue;
    if (row.kind === "user") {
      for (const k of ["code", "intent", "expires", "attempts"]) delete row[k];
    }
    await storePhotos(row, row.owner || row.id);
    await repo.add(row.owner || "", row, row.id);
    await repo.update(row.id, { date: row.date });
    imported++;
  }
  console.log("Imported", imported, "records. Sessions excluded.");
}
main().finally(() => mongoose.disconnect());
