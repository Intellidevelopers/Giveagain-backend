// Start an isolated, loopback-only development replica set using an installed MongoDB binary.
const { spawn } = require("node:child_process");
const path = require("node:path");
const { existsSync, mkdirSync } = require("node:fs");
const mongoose = require("mongoose");
async function main() {
  const cache = path.join(
    require("node:os").homedir(),
    ".cache",
    "mongodb-binaries",
    "mongod-x64-win32-8.2.6.exe",
  );
  const bin =
    process.env.MONGOD_BINARY || (existsSync(cache) ? cache : "mongod");
  const uri = "mongodb://127.0.0.1:27124/?directConnection=true";
  mkdirSync("var/data", { recursive: true });
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 1000 });
  } catch {
    const child = spawn(
      bin,
      [
        "--replSet",
        "giveagain",
        "--bind_ip",
        "127.0.0.1",
        "--port",
        "27124",
        "--dbpath",
        "var/data",
        "--logpath",
        "var/mongo.log",
        "--logappend",
        "--wiredTigerCacheSizeGB",
        "0.25",
      ],
      { stdio: "ignore", detached: true, windowsHide: true },
    );
    child.on("error", () => {
      console.error("Install mongod or specify MONGOD_BINARY");
    });
    child.unref();
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 30000 });
  }
  const db = mongoose.connection.db.admin();
  const hello = await db.command({ hello: 1 });
  if (!hello.setName && hello.isreplicaset)
    await db.command({
      replSetInitiate: {
        _id: "giveagain",
        members: [{ _id: 0, host: "127.0.0.1:27124" }],
      },
    });
  if ((await db.command({ hello: 1 })).setName !== "giveagain")
    throw Error("Unexpected server on 27124");
  console.log("Local replica set running on 127.0.0.1:27124");
}
main().finally(() => mongoose.disconnect());
