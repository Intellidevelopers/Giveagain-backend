import { Context } from "../../core/contracts";
import { notifications } from "./models";
import { users } from "../accounts/models";
export async function notify(
  ctx: Context,
  to: string,
  title: string,
  link: string,
) {
  if (!to) return;
  ctx.events.push({ to, name: "refresh", data: {} });
  if ((await users.get(to)).alerts === "Off") return;
  const data = await notifications.add(to, { title, link });
  ctx.events.push({ to, name: "notification:new", data });
}
