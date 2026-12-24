import { Request, Response } from "express";
import { z } from "zod";
import { Route } from "./routes";
import { Row, check, Event } from "./contracts";
import { execute } from "./commands";
import { read } from "./queries";
import { identify, authenticate, clear } from "../modules/accounts/auth";
const input = z.record(
  z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]*$/),
  z.union([z.string(), z.number(), z.boolean()]).transform(String),
);
export function validate(raw: unknown) {
  const body = input.parse(raw || {});
  for (const [k, v] of Object.entries(body))
    check(
      v.length <= 4000 ||
        ["images", "documents", "photo", "image", "cover"].includes(k),
      "Field too long",
      400,
    );
  return body;
}
export type Emit = (events: Event[]) => void;
export function controller(route: Route, emit: Emit) {
  return async (req: Request, res: Response) => {
    const { action, access, path } = route,
      ctx = await identify(req.cookies.ga_access),
      id = String(Object.values(req.params)[0] || "");
    if (access !== "public") check(ctx.me.id, "Please sign in", 401);
    if (access === "member") check(ctx.me.ready, "Complete your profile");
    if (access === "admin") check(ctx.me.role === "admin");
    if (
      path.startsWith("/organizations/me") ||
      path.startsWith("/verification/")
    )
      check(ctx.me.role === "organization");
    if (req.method === "GET") {
      if (action === "workspace" && !ctx.me.id && req.cookies.ga_refresh) {
        res.status(401).json({ error: "Refresh required" });
        return;
      }
      res.json(
        await read(ctx, action, id, input.parse(req.query), access === "admin"),
      );
      return;
    }
    check(req.is("application/json") || !req.body, "Send JSON", 415);
    const b: Row = { ...validate(req.body), ...route.defaults };
    if (id) b.id = id;
    if (b.scheduledAt)
      b.scheduledAt = z.iso
        .datetime({ offset: true })
        .transform((v) => new Date(v).toISOString())
        .parse(b.scheduledAt);
    if (b.expiry) z.iso.date().parse(b.expiry);
    if (action === "collection")
      check(
        b.method || b.location || b.scheduledAt || b.notes,
        "Enter collection details",
        400,
      );
    if (action === "contact" && path === "/contact")
      check(b.message?.trim(), "Enter a message", 400);
    if (action === "profile" && b.website)
      check(
        /^https?:\/\//i.test(b.website),
        "Use a valid website address",
        400,
      );
    if (path.startsWith("/auth/") && access === "public") {
      res.json(await authenticate(action, b, req, res, ctx));
      return;
    }
    if (action === "request") b.id = b.donationId || b.id;
    if (["conversation", "collection", "review"].includes(action) && !id)
      b.id = b.requestId || b.id;
    if (action === "report") b.id = b.targetId || b.id;
    if (path.endsWith("/respond") && action === "item") {
      b.cause = id;
      delete b.id;
    }
    if (path === "/organizations/invitations/accept") b.title = "Accept";
    if (action === "profile" && path.startsWith("/organizations"))
      check(ctx.me.role === "organization");
    if (
      req.method === "POST" &&
      ["/donations", "/campaigns", "/organization-needs"].includes(path)
    )
      delete b.id;
    const result = await execute(ctx, action, b);
    if (action === "deactivate") clear(res);
    emit(ctx.events);
    res.json(result);
  };
}
