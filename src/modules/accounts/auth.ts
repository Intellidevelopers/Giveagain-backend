import { access } from "../admin/access";
import { Request, Response } from "express";
import {
  randomBytes,
  randomInt,
  createHmac,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { cfg, prod } from "../../config";
import { check, Row, Context, pick, success } from "../../core/contracts";
import { users, sessions } from "./models";
import { send, dispatch, afterCommit } from "./mail";
const digest = (text: string) =>
  createHmac("sha256", cfg.REFRESH_SECRET).update(text).digest("hex");
function credentials(password: string) {
  check(
    password?.length >= 10 && Buffer.byteLength(password) <= 72,
    "Use at least ten characters and at most 72 bytes",
    400,
  );
  return bcrypt.hash(password, 12);
}
async function matches(user: Row, password: string) {
  if (!password || !user.password) return false;
  if (user.password.startsWith("$2"))
    return (
      Buffer.byteLength(password) <= 72 &&
      bcrypt.compare(password, user.password)
    );
  const key = await new Promise<Buffer>((resolve, reject) =>
    scrypt(password, user.id, 64, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );
  return (
    user.password.length === 128 &&
    timingSafeEqual(key, Buffer.from(user.password, "hex"))
  );
}
const makeToken = () => randomBytes(40).toString("hex");
const options = {
  httpOnly: true,
  secure: prod,
  sameSite: "lax" as const,
  path: "/",
};
function issue(res: Response, s: Row, token: string) {
  const access = jwt.sign({ sid: s.id }, cfg.JWT_SECRET, {
    subject: s.owner,
    expiresIn: "15m",
    issuer: "giveagain",
  });
  res.cookie("ga_access", access, { ...options, maxAge: 900000 });
  res.cookie("ga_refresh", token, {
    ...options,
    maxAge: Math.max(0, new Date(s.expires).getTime() - Date.now()),
  });
}
export function clear(res: Response) {
  for (const name of ["ga_access", "ga_refresh", "session"])
    res.clearCookie(name, options);
}
export async function identify(access?: string): Promise<Context> {
  const ctx: Context = { me: {}, sid: "", events: [] };
  if (!access) return ctx;
  let payload;
  try {
    payload = jwt.verify(access, cfg.JWT_SECRET, {
      algorithms: ["HS256"],
      issuer: "giveagain",
    });
  } catch {
    return ctx;
  }
  if (typeof payload === "string" || typeof payload.sid !== "string")
    return ctx;
  const session = await sessions.one({
    id: payload.sid,
    owner: payload.sub,
    expires: { $gt: new Date() },
  });
  if (!session.id) return ctx;
  const user = await users.one({ id: session.owner, status: "Active" });
  return { me: user, sid: session.id, events: [] };
}
export async function authenticate(
  action: string,
  b: Row,
  req: Request,
  res: Response,
  ctx: Context,
) {
  if (action === "logout" || action === "refresh") {
    const hash = digest(String(req.cookies.ga_refresh || ""));
    if (action === "logout") {
      await sessions.remove({ $or: [{ hash }, { id: ctx.sid }] });
      clear(res);
      return success;
    }
    const s = await sessions.one({ hash, expires: { $gt: new Date() } });
    check(
      s.id && (await users.one({ id: s.owner, status: "Active" })).id,
      "Sign in again",
      401,
    );
    const token = makeToken();
    await sessions.update(s.id, { hash: digest(token) }, { hash });
    issue(res, s, token);
    return success;
  }
  const email = z.string().trim().email().max(254).parse(b.email).toLowerCase();
  let user = await users.one({ email });
  if (action === "login") {
    check(
      (await matches(user, b.password)) && user.status === "Active",
      "Check your login details or verify your email",
      401,
    );
    if (b.console === "yes") access(user.role);
    if (!user.password.startsWith("$2") && Buffer.byteLength(b.password) <= 72)
      await users.update(
        user.id,
        { password: await credentials(b.password) },
        { password: user.password },
      );
    const token = makeToken();
    const s = await sessions.add(user.id, {
      hash: digest(token),
      expires: new Date(Date.now() + 2592000000).toISOString(),
      device: (req.get("user-agent") || "").slice(0, 400),
    });
    issue(res, s, token);
    dispatch({
      to: email,
      intent: "login",
      link: "/settings",
      detail: new Date().toUTCString(),
    });
    return { ready: user.ready || "" };
  }
  if (action === "verify" || action === "reset") {
    check(
      user.intent === action &&
        Number(user.expires) > Date.now() &&
        +user.attempts < 5,
      "Request another code",
      400,
    );
    if (!b.code || user.code !== digest(user.id + b.code)) {
      await users.update(
        user.id,
        { attempts: String(+user.attempts + 1) },
        { code: user.code, attempts: user.attempts },
      );
      check(false, "Incorrect code", 400);
    }
    const fields: Row = { code: "", intent: "" };
    if (action === "verify") fields.status = "Active";
    else fields.password = await credentials(b.password);
    await users.update(user.id, fields, {
      code: user.code,
      status: action === "verify" ? "Pending" : "Active",
    });
    if (action === "reset") await sessions.remove({ owner: user.id });
    dispatch({
      to: email,
      intent: action === "reset" ? "password" : "verified",
      link: action === "reset" ? "/contact" : "/onboarding",
    });
    return success;
  }
  if (action === "register") {
    check(
      !user.id &&
        b.name?.trim() &&
        b.phone?.trim() &&
        ["yes", "true"].includes(b.terms),
      "Check account details or sign in",
      400,
    );
    user = await users.add("", {
      ...pick(b, "name phone type website representative country state city"),
      email,
      password: await credentials(b.password),
      status: "Pending",
      role: b.role === "organization" ? "organization" : "individual",
    });
  }
  if (user.id && user.status === (action === "forgot" ? "Active" : "Pending")) {
    const code = String(randomInt(100000, 1000000)),
      intent = action === "forgot" ? "reset" : "verify";
    await users.update(user.id, {
      code: digest(user.id + code),
      expires: String(Date.now() + 900000),
      attempts: "0",
      intent,
    });
    await send({ to: email, code, intent });
  }
  return success;
}
export async function changePassword(ctx: Context, b: Row) {
  const { me, sid } = ctx;
  afterCommit(ctx, { to: me.email, intent: "password", link: "/contact" });
  check(await matches(me, b.current), "Incorrect password");
  await users.update(me.id, { password: await credentials(b.password) });
  await sessions.remove({ owner: me.id, id: { $ne: sid } });
  return success;
}
