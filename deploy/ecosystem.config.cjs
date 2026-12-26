const path = require("node:path");

module.exports = {
  apps: [{
    name: "giveagain-api",
    cwd: path.resolve(__dirname, ".."),
    script: "dist/production.js",
    instances: 1,
    exec_mode: "fork",
    env: { NODE_ENV: "production", PORT: "4124" },
    kill_timeout: 15000,
    max_memory_restart: "600M",
    time: true,
    exp_backoff_restart_delay: 500,
  }],
};
