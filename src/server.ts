import { schedule } from "./maintenance";
import { createServer } from "node:http";
import { Server } from "socket.io";
import mongoose from "mongoose";
import { cfg, log, prod } from "./config";
import { connect } from "./database";
import { createApp } from "./app";
import { sockets } from "./socket";
import { closeMail, connection } from "./modules/accounts/mail";
import { Redis } from "ioredis";
async function start() {
  await connect();
  const redis = connection
    ? new Redis({ ...connection, maxRetriesPerRequest: 1 })
    : null;
  if (redis) await redis.ping();
  const io = new Server({
    serveClient: false,
    cors: { origin: cfg.FRONTEND_URL, credentials: true },
    allowRequest: (req, cb) =>
      cb(
        null,
        !req.headers.origin || cfg.FRONTEND_URL.includes(req.headers.origin),
      ),
  });
  const dispatch = sockets(io);
  const server = createServer(
    createApp((events) => {
      dispatch(events);
    }),
  );
  const stopMaintenance = await schedule(dispatch);
  io.attach(server);
  server.listen(cfg.PORT, "127.0.0.1", () =>
    log.info({ port: cfg.PORT, production: prod }, "GiveAgain API ready"),
  );
  async function shutdown() {
    await io.close();
    await stopMaintenance();
    await closeMail();
    await redis?.quit();
    await mongoose.disconnect();
  }
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}
start().catch((e) => {
  log.error(
    { name: e.name, code: e.code },
    "Startup failed. Check database, Redis and configuration.",
  );
  process.exit(1);
});
