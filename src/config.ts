import "dotenv/config";
import { z } from "zod";
import { initialize } from "./providers";
import pino from "pino";
const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().default(4124),
  MONGODB_URI: z.string().regex(/^mongodb(\+srv)?:\/\//),
  JWT_SECRET: z.string().min(48),
  REFRESH_SECRET: z.string().min(48),
  FRONTEND_URL: z
    .string()
    .transform((v) => v.split(",").map((s) => new URL(s).origin)),
  REDIS_URL: z.string().optional(),
  SMTP_URL: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  CLOUDINARY_URL: z.string().optional(),
  LOG_LEVEL: z.string().default("info"),
});
export const cfg = schema.parse(process.env),
  prod = cfg.NODE_ENV === "production",
  log = pino({ level: cfg.LOG_LEVEL });
export const providers = initialize(process.env);
if (prod && cfg.FRONTEND_URL.some((x) => !x.startsWith("https://")))
  throw Error("Production requires HTTPS");
if (cfg.JWT_SECRET === cfg.REFRESH_SECRET)
  throw Error("Use separate signing keys");
