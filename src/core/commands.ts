import { offerCommands, prepareOffer } from "../modules/exchanges/offers";
import { flush } from "../modules/accounts/mail";
import mongoose from "mongoose";
import { check, Command, Context, Row } from "./contracts";
import { catalogCommands } from "../modules/catalog/service";
import { exchangeCommands, participant } from "../modules/exchanges/service";
import { accountCommands } from "../modules/accounts/service";
import { communicationCommands } from "../modules/communications/service";
import { adminCommands } from "../modules/admin/service";
import { storePhotos, upload } from "../modules/media/service";
const commands: Record<string, Command> = {
  ...accountCommands,
  ...catalogCommands,
  ...exchangeCommands,
  ...offerCommands,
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
  if (a === "item") check(!b.cause, "Use the private offer form", 400);
  if (a === "offer") await prepareOffer(ctx, b);
  if (a === "message" && b.image) {
    const r = await participant(ctx.me.id, b.id);
    const other = r.owner === ctx.me.id ? r.donor : r.owner;
    b.image = await upload(
      ctx.me.id,
      b.image,
      !!r.privateOffer,
      r.privateOffer ? other : "",
    );
  }
  if (["item", "need", "campaign", "profile", "upload"].includes(a))
    await storePhotos(b, ctx.me.id);
  const result = await mongoose.connection.transaction(async () => {
    ctx.events.length = 0;
    ctx.mail = [];
    return commands[a](ctx, b);
  });
  flush(ctx);
  return result;
}
