import {visit} from "./modules/traffic/service";
import { randomUUID } from "node:crypto";
import express, { ErrorRequestHandler } from "express";
import helmet from "helmet";
import cors from "cors";
import compression from "compression";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import mongoose from "mongoose";
import { ZodError } from "zod";
import { cfg, log, prod } from "./config";
import { Problem } from "./core/contracts";
import { routes } from "./core/routes";
import { controller, Emit } from "./core/http";
import { identify } from "./modules/accounts/auth";
import { asset } from "./modules/media/service";
export function createApp(emit: Emit) {
  const app = express(),
    api = express.Router();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    const requestId = randomUUID(),
      start = Date.now();
    res.set("x-request-id", requestId);
    res.once("finish", () => {
      if (res.statusCode >= 400 || Date.now() - start > 500)
        log.info(
          {
            requestId,
            method: req.method,
            status: res.statusCode,
            ms: Date.now() - start,
          },
          "HTTP request",
        );
    });
    next();
  });
  if (prod) app.set("trust proxy", "loopback");
  app.use(
    helmet(),
    cors({ origin: cfg.FRONTEND_URL, credentials: true }),
    compression(),
    cookieParser(),
  );
  app.get("/health", (_, res) => res.json({ status: "up" }));
  app.get("/ready", async (_, res) => {
    await mongoose.connection.db!.admin().ping();
    res.json({ status: "ready" });
  });
  app.use("/api/v1", api);
  api.use((req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    const origin = req.get("origin");
    if (origin && !cfg.FRONTEND_URL.includes(origin)) {
      res.status(403).json({ error: "Origin denied" });
      return;
    }
    next();
  });
  api.get("/media/:id", async (req, res) => {
    const file = await asset(
      req.params.id,
      (await identify(req.cookies.ga_access)).me,
    );
    if (!file.restricted)
      res.set("Cache-Control", "public,max-age=31536000,immutable");
    if (file.url) res.redirect(file.url);
    else res.type("image/jpeg").send(file.buffer);
  });
  const limit = (max: number) =>
    rateLimit({
      windowMs: 600000,
      limit: max,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: "Too many requests. Try again later." },
    });
  api.use(limit(1500));
  const authLimit = limit(45);
  api.use(
    [
      "/auth/register",
      "/auth/login",
      "/auth/forgot-password",
      "/auth/reset-password",
      "/auth/verify-email",
      "/auth/resend-verification",
      "/subscribe",
      "/contact",
    ],
    authLimit,
  );
  api.use(express.json({ limit: "10mb", strict: true }));
  api.post("/traffic", visit);
  for (const route of routes)
    api[route.method.toLowerCase() as "get" | "post" | "patch" | "delete"](
      route.path,
      controller(route, emit),
    );
  app.use((_, res) => {
    res.status(404).json({ error: "Route not found" });
  });
  const errors: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
    const code = (err as { code?: number }).code,
      status =
        err instanceof Problem
          ? err.status
          : err instanceof ZodError || err instanceof SyntaxError
            ? 400
            : code === 11000
              ? 409
              : (err as { status?: number }).status === 413
                ? 413
                : 500;
    if (status === 500)
      log.error({ name: (err as Error).name, code }, "API request failed");
    const message =
      err instanceof Problem
        ? err.message
        : status === 409
          ? "Record already exists"
          : status === 413
            ? "Upload too large"
            : status === 400
              ? "Invalid input"
              : "Unable to process request";
    res
      .status(status)
      .json({
        success: false,
        error: message,
        message,
        code: "HTTP_" + status,
        errors: [],
        requestId: res.get("x-request-id"),
      });
  };
  app.use(errors);
  return app;
}
