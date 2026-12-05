import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import { eq } from "drizzle-orm";
import { api, as, freshSeed, login, type Seed } from "./helpers";
import { env } from "../src/config/env";
import { db } from "../src/db/client";
import { organizations, webhookEvents } from "../src/db/schema";
import { signWebhook, verifyWebhook } from "../src/integrations/webhookSignature";
import { hmac } from "../src/lib/crypto";

let seed: Seed;
const send = (body: object, sig?: string) => {
  const raw = JSON.stringify(body);
  return api().post("/api/v1/webhooks/billing-sandbox").set("Content-Type", "application/json").set("X-WorkSphere-Signature", sig ?? signWebhook(env.WEBHOOK_SECRET, raw)).send(raw);
};

describe("Integrations: webhooks, sandbox billing, analytics service client", () => {
  beforeAll(async () => { seed = await freshSeed(); });

  it("signature helper rejects tampering and stale timestamps", () => {
    const sig = signWebhook("secret-secret-secret", "{}");
    expect(verifyWebhook("secret-secret-secret", "{}", sig)).toBe(true);
    expect(verifyWebhook("secret-secret-secret", '{"x":1}', sig)).toBe(false);
    expect(verifyWebhook("secret-secret-secret", "{}", signWebhook("secret-secret-secret", "{}", Math.floor(Date.now() / 1000) - 3600))).toBe(false);
    expect(verifyWebhook("secret-secret-secret", "{}", undefined)).toBe(false);
  });

  it("processes a verified webhook once; duplicate delivery is acknowledged without side effects", async () => {
    const evt = { id: "evt_test_1", type: "subscription.updated", data: { orgId: seed.globex.id, plan: "PRO" } };
    const r1 = await send(evt);
    expect(r1.status).toBe(200);
    expect(r1.body.data).toMatchObject({ duplicate: false, status: "PROCESSED" });
    const [o] = await db.select().from(organizations).where(eq(organizations.id, seed.globex.id));
    expect(o.plan).toBe("PRO");
    const r2 = await send(evt);
    expect(r2.body.data.duplicate).toBe(true);
    expect((await db.select().from(webhookEvents).where(eq(webhookEvents.eventId, "evt_test_1"))).length).toBe(1);
  });

  it("rejects invalid signatures (401) and unknown providers (404)", async () => {
    const bad = await send({ id: "evt_bad", type: "subscription.updated", data: {} }, "t=1,v1=deadbeef");
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe("INVALID_SIGNATURE");
    const unk = await api().post("/api/v1/webhooks/stripe").send("{}");
    expect(unk.status).toBe(404);
  });

  it("sandbox checkout changes plan via the signed webhook pipeline (owner only)", async () => {
    const ownerTok = (await login("owner@acme.test")).token;
    const res = await as(ownerTok, seed.acme.id).post("/api/v1/billing/checkout").send({ plan: "ENTERPRISE" });
    expect(res.status).toBe(200);
    expect(res.body.data.mode).toMatch(/SANDBOX/);
    const [o] = await db.select().from(organizations).where(eq(organizations.id, seed.acme.id));
    expect(o.plan).toBe("ENTERPRISE");
    const pmTok = (await login("pm@acme.test")).token;
    expect((await as(pmTok, seed.acme.id).post("/api/v1/billing/checkout").send({ plan: "FREE" })).status).toBe(403);
  });

  describe("analytics service-to-service client", () => {
    let server: http.Server;
    let received: { headers: http.IncomingHttpHeaders; body: string } | null = null;
    const prevUrl = env.ANALYTICS_URL;
    beforeAll(async () => {
      server = http.createServer((req, res) => {
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
          received = { headers: req.headers, body };
          const ok = req.headers["x-signature"] === hmac(env.SERVICE_SHARED_SECRET, `${req.headers["x-timestamp"]}.${body}`);
          res.writeHead(ok ? 200 : 401, { "Content-Type": "application/json" });
          res.end(JSON.stringify(ok ? { projects: [], generated_at: "now" } : { detail: "bad signature" }));
        });
      }).listen(0);
      await new Promise((r) => server.once("listening", r));
      (env as { ANALYTICS_URL: string }).ANALYTICS_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    });
    afterAll(() => { server.close(); (env as { ANALYTICS_URL: string }).ANALYTICS_URL = prevUrl; });

    it("signs requests with HMAC and only sends the caller's tenant data", async () => {
      const tok = (await login("owner@globex.test")).token;
      const res = await as(tok, seed.globex.id).get("/api/v1/analytics/projects");
      expect(res.status).toBe(200);
      const payload = JSON.parse(received!.body);
      expect(payload.org_id).toBe(seed.globex.id);
      expect(payload.tasks.every((t: { project_name: string }) => ["ERP Rollout", "Warehouse Automation"].includes(t.project_name))).toBe(true);
      expect(received!.headers["x-service-id"]).toBe("worksphere-api");
    });

    it("returns a safe 503 when the analytics service is down", async () => {
      (env as { ANALYTICS_URL: string }).ANALYTICS_URL = "http://127.0.0.1:1";
      const tok = (await login("owner@acme.test")).token;
      const res = await as(tok, seed.acme.id).get("/api/v1/analytics/workload");
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe("ANALYTICS_UNAVAILABLE");
      // Core dashboard (computed in Postgres) still works
      expect((await as(tok, seed.acme.id).get("/api/v1/dashboard")).status).toBe(200);
    });
  });
});
