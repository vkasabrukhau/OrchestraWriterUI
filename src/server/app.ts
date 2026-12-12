// The Hono app behind every /api/* request. Next.js mounts it in
// src/app/api/[[...route]]/route.ts; tests drive it directly with app.request().
//
// Order: optional CORS -> CSRF -> body limit -> DB-free routes (health,
// config) -> database gate -> Better Auth -> resource routes.
// One error handler (routes/errors.ts) answers for all of them.
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { csrf } from "hono/csrf";
import type { AppConfig } from "@/shared/api";
import { auth } from "./auth";
import { env } from "./config/env";
import { query } from "./db/client";
import { databaseStatus, ensureDatabase } from "./db/readiness";
import { activityRoutes } from "./routes/activity";
import { errorBody, handleError, handleNotFound } from "./routes/errors";
import { exportsRoutes } from "./routes/exports";
import { jobsRoutes } from "./routes/jobs";
import { meRoutes } from "./routes/me";
import { programsRoutes } from "./routes/programs";
import { projectsRoutes } from "./routes/projects";
import { uploadsRoutes } from "./routes/uploads";

/** JSON bodies only (files go straight to S3). Sync state for a long piece is the largest. */
const MAX_BODY_BYTES = 4 * 1024 * 1024;

export function createApp() {
  const app = new Hono().basePath("/api");

  // A frontend on another origin needs CORS with credentials so the session
  // cookie travels. The Next.js app itself is same-origin and needs none of this.
  if (env.corsOrigins.length > 0) {
    app.use("*", cors({ origin: env.corsOrigins, credentials: true }));
  }

  // Defense in depth next to SameSite=Lax session cookies: form-style requests
  // (urlencoded, multipart, text/plain) must come from our own origin(s).
  // JSON requests from the app are unaffected; Better Auth runs its own check.
  app.use("*", csrf({ origin: [env.auth.url, ...env.corsOrigins] }));

  app.use(
    "*",
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => c.json(errorBody("Request body is too large", "too_large"), 413),
    }),
  );

  // Liveness (App Runner polls this). DB-free so a DB blip does not restart the service.
  app.get("/health", (c) => c.json({ ok: true }));
  // Readiness: proves the pool can reach Postgres and that the boot migrations
  // did not fail (a reachable database with the wrong schema is not ready).
  app.get("/health/db", async (c) => {
    try {
      await query("SELECT 1");
    } catch (err) {
      console.error("DB health check failed", err);
      return c.json({ ok: false }, 503);
    }
    if (databaseStatus() === "failed") return c.json({ ok: false, reason: "migrations_failed" }, 503);
    return c.json({ ok: true });
  });
  // What the frontend needs to know before anyone is signed in.
  app.get("/config", (c) => {
    const config: AppConfig = {
      googleEnabled: Boolean(env.auth.google.clientId && env.auth.google.clientSecret),
      sampleEnabled: env.sampleProject,
    };
    return c.json(config);
  });

  // Everything below needs Postgres: wait for boot migrations, 503 while unreachable.
  app.use("*", async (_c, next) => {
    await ensureDatabase();
    await next();
  });

  // Every Better Auth endpoint lives under /api/auth/*.
  app.on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw));

  app.route("/me", meRoutes);
  app.route("/uploads", uploadsRoutes);
  app.route("/projects", projectsRoutes);
  app.route("/exports", exportsRoutes);
  app.route("/programs", programsRoutes);
  app.route("/activity", activityRoutes);
  app.route("/jobs", jobsRoutes);

  app.notFound(handleNotFound);
  app.onError(handleError);
  return app;
}

export const app = createApp();
