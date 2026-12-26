import { afterCommit } from "../accounts/mail";
import type { Intent } from "../accounts/templates";
import { Context } from "../../core/contracts";
import { notifications } from "./models";
import { users } from "../accounts/models";
export async function notify(
  ctx: Context,
  to: string,
  title: string,
  link: string,
  intent: Intent | false = "activity",
) {
  if (!to) return;
  ctx.events.push({ to, name: "refresh", data: {} });
  const recipient = await users.get(to);
  if (recipient.alerts === "Off") return;
  if (intent && recipient.email && recipient.status === "Active")
    afterCommit(ctx, { to: recipient.email, intent, link, detail: title });
  const data = await notifications.add(to, { title, link });
  ctx.events.push({ to, name: "notification:new", data });
}
