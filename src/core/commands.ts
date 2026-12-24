import mongoose from "mongoose";
import { check, Command, Context, Row } from "./contracts";
import { catalogCommands } from "../modules/catalog/service";
import { exchangeCommands, participant } from "../modules/exchanges/service";
import { accountCommands } from "../modules/accounts/service";
import { communicationCommands } from "../modules/communications/service";
import { adminCommands } from "../modules/admin/service";
import { storePhotos } from "../modules/media/service";
const commands: Record<string, Command> = {
  ...accountCommands,
  ...catalogCommands,
  ...exchangeCommands,
  ...communicationCommands,
  ...adminCommands,
  async upload(_, b) {
    check(b.image, "Choose a photo", 400);
    return { url: b.image };
  },
  async conversation(ctx, b) {
    const r = await participant(ctx.me.id, b.id);
    return { id: r.id };
  },
};
export async function execute(ctx: Context, a: string, b: Row) {
  check(Object.hasOwn(commands, a), "Unknown operation", 404);
  if (["item", "need", "campaign", "profile", "message", "upload"].includes(a))
    await storePhotos(b, ctx.me.id);
  return mongoose.connection.transaction(async () => {
    ctx.events.length = 0;
    return commands[a](ctx, b);
  });
}
