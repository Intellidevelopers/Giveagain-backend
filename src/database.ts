import {traffic} from "./modules/traffic/service";
import mongoose from "mongoose";
import { cfg } from "./config";
import * as accounts from "./modules/accounts/models";
import * as catalog from "./modules/catalog/models";
import * as communications from "./modules/communications/models";
import * as exchanges from "./modules/exchanges/models";
import * as admin from "./modules/admin/models";
import { media } from "./modules/media/service";
export const repositories = [
  ...Object.values(accounts),
  ...Object.values(catalog),
  ...Object.values(communications),
  ...Object.values(exchanges),
  ...Object.values(admin),
  media,
];
export async function connect() {
  await mongoose.connect(cfg.MONGODB_URI, {
    serverSelectionTimeoutMS: 8000,
    maxPoolSize: 30,
  });
  const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== "isdbgrid")
    throw Error("MongoDB replica set required");
  await traffic.init();
  await Promise.all(repositories.map((repo) => repo.init()));
}
