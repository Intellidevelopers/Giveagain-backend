import type { Mail } from "../modules/accounts/templates";
export type Row = Record<string, string>;
export class Problem extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function check(
  ok: unknown,
  message = "Access denied",
  status = 403,
): asserts ok {
  if (!ok) throw new Problem(message, status);
}
export function pick(row: Row, keys: string): Row {
  return Object.fromEntries(
    keys
      .split(" ")
      .filter((k) => typeof row[k] === "string")
      .map((k) => [k, row[k]]),
  );
}
export const profile =
  "name bio photo cover country state city area interests purpose website type communities";
export const personal =
  profile +
  " phone representative position address identification documents alerts privacy step";
export const safe = (u: Row) =>
  pick(
    u,
    "id kind date role verified status email ready blocked slug " + personal,
  );
export type Event = { to: string; name: string; data: Row };
export type Context = { me: Row; sid: string; events: Event[]; mail?: Mail[] };
export type Command = (ctx: Context, input: Row) => Promise<Row>;
export const success = { ok: "yes" };
