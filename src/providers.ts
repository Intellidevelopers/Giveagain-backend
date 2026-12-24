import { z } from "zod";
type RedisSettings = {
  host: string;
  port: number;
  db: number;
  username?: string;
  password?: string;
  tls?: { servername: string };
  connectTimeout: number;
};
import nodemailer from "nodemailer";
import { v2 as cloud } from "cloudinary";

type Env = Record<string, string | undefined>;
function required(value: string | undefined, key: string) {
  if (!value) throw Error("Missing " + key);
  return value;
}
function number(
  value: string | undefined,
  fallback: number,
  name: string,
  min = 1,
) {
  const n = Number(value || fallback);
  if (!Number.isInteger(n) || n < min || n > 65535)
    throw Error("Invalid " + name);
  return n;
}
function flag(value: string | undefined, fallback: boolean, name: string) {
  if (!value) return fallback;
  if (value !== "true" && value !== "false") throw Error("Invalid " + name);
  return value === "true";
}
function address(raw: string, schemes: string[], key: string) {
  try {
    const u = new URL(raw);
    if (schemes.includes(u.protocol) && u.hostname) return u;
  } catch {
    /* report field only */
  }
  throw Error("Invalid " + key);
}
function decode(value: string, key: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw Error("Invalid encoding in " + key);
  }
}
export function settings(e: Env) {
  const production = e.NODE_ENV === "production";
  let redis: RedisSettings | null = null;
  if (e.REDIS_URL || e.REDIS_HOST || e.REDIS_PASSWORD || e.REDIS_USERNAME) {
    const u = e.REDIS_URL
      ? address(e.REDIS_URL, ["redis:", "rediss:"], "REDIS_URL")
      : null;
    const host = u?.hostname || required(e.REDIS_HOST, "REDIS_HOST");
    const tls = u
      ? u.protocol === "rediss:"
      : flag(e.REDIS_TLS, false, "REDIS_TLS");
    redis = {
      host,
      port: number(u ? u.port : e.REDIS_PORT, 6379, "REDIS_PORT"),
      username: u
        ? decode(u.username, "REDIS_URL") || undefined
        : e.REDIS_USERNAME || undefined,
      password: u
        ? decode(u.password, "REDIS_URL") || undefined
        : e.REDIS_PASSWORD || undefined,
      db: number(u ? u.pathname.slice(1) : e.REDIS_DB, 0, "REDIS_DB", 0),
      ...(tls ? { tls: { servername: host } } : {}),
      connectTimeout: 8000,
    };
  }
  let smtp = null;
  if (
    e.SMTP_URL ||
    e.SMTP_HOST ||
    e.SMTP_USER ||
    e.SMTP_PASSWORD ||
    e.EMAIL_FROM
  ) {
    const u = e.SMTP_URL
      ? address(e.SMTP_URL, ["smtp:", "smtps:"], "SMTP_URL")
      : null;
    const host = u?.hostname || required(e.SMTP_HOST, "SMTP_HOST");
    const port = number(
      u ? u.port : e.SMTP_PORT,
      u?.protocol === "smtps:" ? 465 : 587,
      "SMTP_PORT",
    );
    const secure = u
      ? u.protocol === "smtps:"
      : flag(e.SMTP_SECURE, port === 465, "SMTP_SECURE");
    const user = u ? decode(u.username, "SMTP_URL") : e.SMTP_USER;
    const pass = u ? decode(u.password, "SMTP_URL") : e.SMTP_PASSWORD;
    if (Boolean(user) !== Boolean(pass))
      throw Error("Set both SMTP_USER and SMTP_PASSWORD");
    const from = required(e.EMAIL_FROM, "EMAIL_FROM");
    if (
      /[\r\n]/.test(from) ||
      !z.email().safeParse(from.match(/<([^>]+)>$/)?.[1] || from).success
    )
      throw Error("Invalid EMAIL_FROM");
    smtp = {
      host,
      port,
      secure,
      requireTLS:
        !secure &&
        (production || flag(e.SMTP_REQUIRE_TLS, true, "SMTP_REQUIRE_TLS")),
      auth: user && pass ? { user, pass } : undefined,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 15000,
    };
  }
  const storage = e.STORAGE_PROVIDER || "auto";
  if (!["auto", "local", "cloudinary"].includes(storage))
    throw Error("Invalid STORAGE_PROVIDER");
  let cloudinary = null;
  if (
    storage !== "local" &&
    (storage === "cloudinary" ||
      e.CLOUDINARY_URL ||
      e.CLOUDINARY_CLOUD_NAME ||
      e.CLOUDINARY_API_KEY ||
      e.CLOUDINARY_API_SECRET)
  ) {
    const u = e.CLOUDINARY_URL
      ? address(e.CLOUDINARY_URL, ["cloudinary:"], "CLOUDINARY_URL")
      : null;
    const cloud_name = required(
      u?.hostname || e.CLOUDINARY_CLOUD_NAME,
      "CLOUDINARY_CLOUD_NAME",
    );
    if (!/^[a-zA-Z0-9_-]+$/.test(cloud_name))
      throw Error("Invalid CLOUDINARY_CLOUD_NAME");
    cloudinary = {
      cloud_name,
      api_key: required(
        u ? decode(u.username, "CLOUDINARY_URL") : e.CLOUDINARY_API_KEY,
        "CLOUDINARY_API_KEY",
      ),
      api_secret: required(
        u ? decode(u.password, "CLOUDINARY_URL") : e.CLOUDINARY_API_SECRET,
        "CLOUDINARY_API_SECRET",
      ),
      secure: true,
    };
  }
  if (production && (!redis || !smtp || !cloudinary))
    throw Error("Production requires Redis, SMTP and Cloudinary");
  return { redis, smtp, cloudinary };
}
export function initialize(env: Env) {
  const providers = settings(env);
  if (providers.cloudinary) cloud.config(providers.cloudinary);
  return {
    ...providers,
    transport: providers.smtp
      ? nodemailer.createTransport(providers.smtp)
      : null,
  };
}
