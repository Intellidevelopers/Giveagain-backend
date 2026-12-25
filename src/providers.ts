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
  if (e.REDIS_URL) {
    const u = address(e.REDIS_URL, ["redis:", "rediss:"], "REDIS_URL");
    if (u.hash || u.search || !/^\/?\d*$/.test(u.pathname))
      throw Error("Invalid REDIS_URL");
    const host = u.hostname.replace(/^\[|\]$/g, "");
    redis = {
      host,
      port: number(u.port, 6379, "REDIS_URL"),
      username: decode(u.username, "REDIS_URL") || undefined,
      password: decode(u.password, "REDIS_URL") || undefined,
      db: number(u.pathname.slice(1), 0, "REDIS_URL", 0),
      ...(u.protocol === "rediss:" ? { tls: { servername: host } } : {}),
      connectTimeout: 8000,
    };
  }
  let smtp = null;
  if (e.GMAIL_EMAIL || e.GMAIL_APP_PASSWORD) {
    const user = required(e.GMAIL_EMAIL, "GMAIL_EMAIL").trim();
    if (!z.email().safeParse(user).success) throw Error("Invalid GMAIL_EMAIL");
    const pass = required(e.GMAIL_APP_PASSWORD, "GMAIL_APP_PASSWORD").replace(
      /\s/g,
      "",
    );
    if (!/^[a-zA-Z0-9]{16}$/.test(pass))
      throw Error("Use a 16-character GMAIL_APP_PASSWORD");
    smtp = {
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user, pass },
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
