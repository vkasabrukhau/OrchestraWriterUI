import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app, Client, PASSWORD, setupDatabase, signUp, teardown, uniqueEmail } from "./helpers";

beforeAll(setupDatabase);
afterAll(teardown);

describe("public endpoints", () => {
  it("answers health, db health and config without a session", async () => {
    const anon = new Client();
    expect((await anon.get("/api/health")).body).toEqual({ ok: true });
    expect((await anon.get("/api/health/db")).body).toEqual({ ok: true });
    const config = await anon.get<{ googleEnabled: boolean }>("/api/config");
    expect(typeof config.body.googleEnabled).toBe("boolean");
  });

  it("reports not ready when the boot migrations failed, even though Postgres answers", async () => {
    // readiness.ts keeps its state on globalThis (see the comment there)
    const state = (globalThis as { __orchestraDbState?: { status: string } }).__orchestraDbState!;
    expect(state.status).toBe("ready");
    state.status = "failed";
    try {
      const res = await new Client().get("/api/health/db");
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ ok: false, reason: "migrations_failed" });
      // liveness is unaffected, so App Runner does not restart the service in a loop
      expect((await new Client().get("/api/health")).status).toBe(200);
    } finally {
      state.status = "ready";
    }
  });

  it("answers unknown API paths with a JSON 404", async () => {
    const res = await new Client().get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Not found", code: "not_found" });
  });
});

describe("protected routes", () => {
  const routes: Array<[string, string]> = [
    ["GET", "/api/me"],
    ["PUT", "/api/me"],
    ["DELETE", "/api/me"],
    ["GET", "/api/me/usage"],
    ["POST", "/api/uploads"],
    ["GET", "/api/projects"],
    ["POST", "/api/projects"],
    ["GET", "/api/projects/1"],
    ["PATCH", "/api/projects/1"],
    ["DELETE", "/api/projects/1"],
    ["POST", "/api/projects/1/score"],
    ["POST", "/api/projects/1/audio"],
    ["DELETE", "/api/projects/1/audio"],
    ["GET", "/api/projects/1/urls"],
    ["PUT", "/api/projects/1/sync"],
    ["PUT", "/api/projects/1/display"],
    ["PUT", "/api/projects/1/motifs"],
    ["GET", "/api/projects/1/exports"],
    ["POST", "/api/projects/1/exports"],
    ["GET", "/api/exports/1/download-url"],
    ["GET", "/api/jobs/1"],
    ["GET", "/api/programs"],
    ["POST", "/api/programs"],
    ["GET", "/api/programs/1"],
    ["PATCH", "/api/programs/1"],
    ["DELETE", "/api/programs/1"],
    ["GET", "/api/activity"],
  ];

  it.each(routes)("%s %s is 401 without a session", async (method, path) => {
    const res = await new Client().request(method, path, method === "GET" || method === "DELETE" ? undefined : {});
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ error: "Not signed in" });
  });

  it("rejects form-style requests from another origin (CSRF)", async () => {
    const { client } = await signUp();
    const res = await app.request("http://localhost:3000/api/projects", {
      method: "POST",
      headers: { origin: "https://evil.example", "content-type": "text/plain", cookie: client.cookieHeader() },
      body: JSON.stringify({ title: "csrf" }),
    });
    expect(res.status).toBe(403);
    expect((await client.get<{ projects: unknown[] }>("/api/projects")).body.projects).toEqual([]);
  });

  it("rejects a forged session cookie", async () => {
    const client = new Client();
    client.jar.set("better-auth.session_token", "forged.value");
    expect((await client.get("/api/projects")).status).toBe(401);
  });
});

describe("sessions", () => {
  it("signs up, reads the session, signs out, and signs back in", async () => {
    const email = uniqueEmail("session");
    const { client, userId } = await signUp("Grace Hopper", email);
    expect(client.jar.has("better-auth.session_token")).toBe(true);

    const session = await client.get<{ user: { id: string; email: string } }>("/api/auth/get-session");
    expect(session.body.user).toMatchObject({ id: userId, email });
    expect((await client.get("/api/projects")).status).toBe(200);

    const out = await client.post("/api/auth/sign-out", {});
    expect(out.status).toBe(200);
    expect(client.jar.has("better-auth.session_token")).toBe(false);
    expect((await client.get("/api/auth/get-session")).body).toBeNull();
    expect((await client.get("/api/projects")).status).toBe(401);

    const wrong = await client.post("/api/auth/sign-in/email", { email, password: "not-the-password" });
    expect(wrong.status).toBe(401);
    const back = await client.post("/api/auth/sign-in/email", { email, password: PASSWORD });
    expect(back.status).toBe(200);
    expect((await client.get("/api/projects")).status).toBe(200);
  });
});
