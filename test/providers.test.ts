import { test, expect } from "vitest";
import { settings } from "../src/providers";
test("development without credentials stays local", () => {
  expect(settings({})).toEqual({ smtp: null, redis: null, cloudinary: null });
  expect(() => settings({ NODE_ENV: "production" })).toThrow();
});
test("individual provider credentials preserve special characters and TLS", () => {
  const result = settings({
    REDIS_HOST: "cache.example.org",
    REDIS_TLS: "true",
    REDIS_PASSWORD: "a#b@c",
    REDIS_DB: "2",
    SMTP_HOST: "mail.example.org",
    SMTP_USER: "user@example.org",
    SMTP_PASSWORD: "a#b@c",
    EMAIL_FROM: "GiveAgain <hello@example.org>",
    CLOUDINARY_CLOUD_NAME: "giveagain",
    CLOUDINARY_API_KEY: "key",
    CLOUDINARY_API_SECRET: "a#b@c",
  });
  expect(result.smtp).toMatchObject({
    secure: false,
    requireTLS: true,
    port: 587,
    auth: { pass: "a#b@c" },
  });
  expect(result.redis).toMatchObject({
    password: "a#b@c",
    db: 2,
    tls: { servername: "cache.example.org" },
  });
  expect(result.cloudinary).toMatchObject({
    api_secret: "a#b@c",
    secure: true,
  });
});
test("connection URL support", () => {
  const result = settings({
    REDIS_URL: "rediss://user:p%23ss@redis.example.org:6380/1",
    SMTP_URL: "smtps://mail:p%40ss@smtp.example.org",
    EMAIL_FROM: "admin@example.org",
    CLOUDINARY_URL: "cloudinary://123:secret@mycloud",
  });
  expect(result.redis).toMatchObject({ port: 6380, password: "p#ss", db: 1 });
  expect(result.smtp).toMatchObject({
    secure: true,
    port: 465,
    auth: { pass: "p@ss" },
  });
  expect(result.cloudinary).toMatchObject({
    cloud_name: "mycloud",
    api_key: "123",
  });
});
test("reject incomplete credentials and invalid endpoints without exposing secrets", () => {
  expect(() => settings({ SMTP_HOST: "localhost", SMTP_USER: "test" })).toThrow(
    "SMTP_PASSWORD",
  );
  expect(() => settings({ CLOUDINARY_API_KEY: "secret" })).toThrow(
    "CLOUDINARY_CLOUD_NAME",
  );
  expect(() => settings({ REDIS_URL: "https://secret" })).toThrow(
    "Invalid REDIS_URL",
  );
  expect(() =>
    settings({ SMTP_HOST: "localhost", EMAIL_FROM: "invalid" }),
  ).toThrow("Invalid EMAIL_FROM");
});
