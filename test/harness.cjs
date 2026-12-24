const crypto = require("node:crypto");
const mongoose = require("mongoose");
const name = "giveagain_test_" + crypto.randomUUID().replaceAll("-", "");
Object.assign(process.env, {
  NODE_ENV: "test",
  REDIS_HOST: "",
  REDIS_USERNAME: "",
  REDIS_PASSWORD: "",
  SMTP_HOST: "",
  SMTP_USER: "",
  SMTP_PASSWORD: "",
  EMAIL_FROM: "",
  STORAGE_PROVIDER: "local",
  FRONTEND_URL: process.env.TEST_WEB_ORIGIN || "http://127.0.0.1:3124",
  JWT_SECRET: crypto.randomBytes(48).toString("hex"),
  REFRESH_SECRET: crypto.randomBytes(48).toString("hex"),
  MONGODB_URI: "mongodb://127.0.0.1:27124/" + name + "?replicaSet=giveagain",
  REDIS_URL: "",
  CLOUDINARY_URL: "",
  SMTP_URL: "",
});
const { connect } = require("../dist/database");
const { testInbox } = require("../dist/modules/accounts/mail");
const { createApp } = require("../dist/app");
const { Server } = require("socket.io");
const { sockets } = require("../dist/socket");
module.exports = async function start() {
  await connect();
  const io = new Server();
  const app = createApp(sockets(io));
  const server = app.listen(0, "127.0.0.1");
  io.attach(server);
  await new Promise((r) => server.once("listening", r));
  const url = "http://127.0.0.1:" + server.address().port;
  return {
    app,
    url,
    code: (email) => testInbox.get(email.toLowerCase()),
    close: async () => {
      await io.close();
      if (mongoose.connection.name === name)
        await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    },
  };
};
