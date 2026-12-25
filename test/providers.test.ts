import { test, expect } from "vitest";
import { settings } from "../src/providers";
test("development without credentials stays local", () => {
  expect(settings({})).toEqual({ smtp: null, redis: null, cloudinary: null });
  expect(() => settings({ NODE_ENV: "production" })).toThrow();
});
test("individual provider credentials preserve special characters and TLS", () => {
  const result = settings({
    REDIS_URL: "rediss://default:a%23b%40c@cache.example.org:6379/2",
    GMAIL_EMAIL: "sender@gmail.com",
    GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop",
    CLOUDINARY_CLOUD_NAME: "giveagain",
    CLOUDINARY_API_KEY: "key",
    CLOUDINARY_API_SECRET: "a#b@c",
  });
  expect(result.smtp).toMatchObject({
    host: "smtp.gmail.com",
    secure: true,
    port: 465,
    auth: { user: "sender@gmail.com", pass: "abcdefghijklmnop" },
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
    CLOUDINARY_URL: "cloudinary://123:secret@mycloud",
  });
  expect(result.redis).toMatchObject({ port: 6380, password: "p#ss", db: 1 });
  expect(result.smtp).toBeNull();
  expect(result.cloudinary).toMatchObject({
    cloud_name: "mycloud",
    api_key: "123",
  });
});
test("reject incomplete credentials and invalid endpoints without exposing secrets", () => {
  expect(() => settings({ GMAIL_EMAIL: "sender@gmail.com" })).toThrow(
    "GMAIL_APP_PASSWORD",
  );
  expect(() => settings({ CLOUDINARY_API_KEY: "secret" })).toThrow(
    "CLOUDINARY_CLOUD_NAME",
  );
  expect(() => settings({ REDIS_URL: "https://secret" })).toThrow(
    "Invalid REDIS_URL",
  );
  expect(() => settings({ GMAIL_EMAIL: "invalid" })).toThrow(
    "Invalid GMAIL_EMAIL",
  );
});
