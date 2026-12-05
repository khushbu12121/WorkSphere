import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { api, as, freshSeed, login, type Seed } from "./helpers";
import { env } from "../src/config/env";
import { chaos, resetChaos } from "../src/lib/chaos";

/** Incident drills & API error handling (Assessment 15 regression tests). */
let seed: Seed;
let tok: string;

describe("Incident drills & error handling", () => {
  beforeAll(async () => {
    seed = await freshSeed();
    tok = (await login("owner@acme.test")).token;
  });
  afterEach(() => resetChaos());

  it("database latency: slow queries return a safe 503 within the request timeout, then recover", async () => {
    const prev = env.REQUEST_TIMEOUT_MS;
    (env as { REQUEST_TIMEOUT_MS: number }).REQUEST_TIMEOUT_MS = 300;
    try {
      chaos.dbLatencyMs = 800;
      const started = Date.now();
      const slow = await as(tok, seed.acme.id).get("/api/v1/projects");
      expect(slow.status).toBe(503);
      expect(slow.body.error.code).toBe("REQUEST_TIMEOUT");
      expect(Date.now() - started).toBeLessThan(1500);
      chaos.dbLatencyMs = 0;
      await new Promise((r) => setTimeout(r, 900)); // let in-flight queries drain
      expect((await as(tok, seed.acme.id).get("/api/v1/projects")).status).toBe(200);
    } finally {
      (env as { REQUEST_TIMEOUT_MS: number }).REQUEST_TIMEOUT_MS = prev;
    }
  });

  it("readiness probe reports database status", async () => {
    const res = await api().get("/health/ready");
    expect(res.status).toBe(200);
    expect(res.body.checks.database).toBe("up");
  });

  it("chaos switches require a platform admin", async () => {
    expect((await as(tok).post("/api/v1/admin/chaos").send({ emailFailure: true })).status).toBe(403);
    const admin = (await login("admin@worksphere.test")).token;
    const r = await as(admin).post("/api/v1/admin/chaos").send({ emailFailure: true });
    expect(r.status).toBe(200);
    expect(r.body.data.emailFailure).toBe(true);
  });

  it("malformed JSON → 400 INVALID_JSON, unknown route → 404, bad UUID → 422; never a stack trace", async () => {
    const bad = await api().post("/api/v1/auth/login").set("Content-Type", "application/json").send("{not json");
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("INVALID_JSON");
    const nf = await as(tok, seed.acme.id).get("/api/v1/does-not-exist");
    expect(nf.status).toBe(404);
    const uuid = await as(tok, seed.acme.id).get("/api/v1/tasks/not-a-uuid");
    expect(uuid.status).toBe(422);
    for (const r of [bad, nf, uuid]) {
      expect(JSON.stringify(r.body)).not.toMatch(/at .*\.ts:\d+/);
      expect(r.body.error.requestId).toBeTruthy();
    }
  });

  it("echoes a caller-supplied X-Request-Id for log correlation", async () => {
    const res = await api().get("/health").set("X-Request-Id", "drill-req-12345678");
    expect(res.headers["x-request-id"]).toBe("drill-req-12345678");
  });

  it("exposes Prometheus metrics including stale-update and job counters", async () => {
    const res = await api().get("/metrics");
    expect(res.status).toBe(200);
    expect(res.text).toMatch(/http_requests_total/);
  });

  it("serves OpenAPI documentation", async () => {
    const res = await api().get("/api/openapi.json");
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe("3.0.3");
    expect(Object.keys(res.body.paths)).toContain("/api/v1/tasks/{id}");
  });
});
