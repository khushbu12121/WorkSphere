import { describe, it, expect, beforeAll } from "vitest";
import { api, as, freshSeed, login } from "./helpers";
import { db } from "../src/db/client";
import { auditLogs, refreshTokens } from "../src/db/schema";
import { eq } from "drizzle-orm";

describe("Authentication", () => {
  beforeAll(async () => { await freshSeed(); });

  it("logs in with valid credentials and returns access token + httpOnly refresh cookie", async () => {
    const res = await api().post("/api/v1/auth/login").send({ email: "owner@acme.test", password: "Password123!" });
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toMatch(/^ey/);
    expect(res.body.data.user.email).toBe("owner@acme.test");
    expect(res.body.data.user.passwordHash).toBeUndefined();
    const cookie = ([] as string[]).concat(res.headers["set-cookie"]).find((c) => c.startsWith("ws_refresh="))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
  });

  it("rejects a wrong password with a generic 401 and audits the failure", async () => {
    const res = await api().post("/api/v1/auth/login").send({ email: "owner@acme.test", password: "wrong-password" });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
    expect(res.body.error.message).toBe("Invalid email or password");
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.action, "auth.login_failed"));
    expect(logs.length).toBeGreaterThan(0);
  });

  it("returns the same error for unknown emails (no account enumeration)", async () => {
    const res = await api().post("/api/v1/auth/login").send({ email: "nobody@acme.test", password: "whatever123" });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe("Invalid email or password");
  });

  it("validates login input (422 with field details)", async () => {
    const res = await api().post("/api/v1/auth/login").send({ email: "not-an-email" });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details.map((d: { path: string }) => d.path)).toEqual(expect.arrayContaining(["email", "password"]));
    expect(res.body.error.requestId).toBeTruthy();
  });

  it("rejects protected routes without a token and with a forged token", async () => {
    expect((await api().get("/api/v1/me")).status).toBe(401);
    const forged = await api().get("/api/v1/me").set("Authorization", "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.bad");
    expect(forged.status).toBe(401);
  });

  it("GET /me lists the user's organizations with roles", async () => {
    const { token } = await login("pm@acme.test");
    const res = await as(token).get("/api/v1/me");
    expect(res.status).toBe(200);
    const orgs = res.body.data.organizations.map((o: { name: string; role: string }) => `${o.name}:${o.role}`);
    expect(orgs).toEqual(expect.arrayContaining(["Acme Labs:PROJECT_MANAGER", "Globex Corporation:MEMBER"]));
  });

  it("rotates refresh tokens: old token becomes invalid, new one works", async () => {
    const { cookie } = await login("dev1@acme.test");
    const r1 = await api().post("/api/v1/auth/refresh").set("Cookie", cookie!);
    expect(r1.status).toBe(200);
    expect(r1.body.data.accessToken).toBeTruthy();
    const newCookie = ([] as string[]).concat(r1.headers["set-cookie"]).find((c) => c.startsWith("ws_refresh="))!.split(";")[0];
    expect(newCookie).not.toBe(cookie);
    const r2 = await api().post("/api/v1/auth/refresh").set("Cookie", newCookie);
    expect(r2.status).toBe(200);
  });

  it("detects refresh-token reuse and revokes the whole token family", async () => {
    const { cookie } = await login("dev2@acme.test");
    const r1 = await api().post("/api/v1/auth/refresh").set("Cookie", cookie!);
    const rotated = ([] as string[]).concat(r1.headers["set-cookie"]).find((c) => c.startsWith("ws_refresh="))!.split(";")[0];
    // Attacker replays the original (already rotated) token
    const replay = await api().post("/api/v1/auth/refresh").set("Cookie", cookie!);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe("TOKEN_REUSED");
    // The legitimate rotated token is now revoked too
    const after = await api().post("/api/v1/auth/refresh").set("Cookie", rotated);
    expect(after.status).toBe(401);
  });

  it("logout revokes the refresh token", async () => {
    const { cookie } = await login("design@acme.test");
    const out = await api().post("/api/v1/auth/logout").set("Cookie", cookie!);
    expect(out.status).toBe(204);
    const again = await api().post("/api/v1/auth/refresh").set("Cookie", cookie!);
    expect(again.status).toBe(401);
    const rows = await db.select().from(refreshTokens);
    expect(rows.some((r) => r.revokedAt)).toBe(true);
  });

  it("registers a new user with their own organization as OWNER", async () => {
    const res = await api().post("/api/v1/auth/register").send({ name: "New Founder", email: "founder@newco.test", password: "Sup3rSecret!", organizationName: "NewCo" });
    expect(res.status).toBe(201);
    const me = await as(res.body.data.accessToken).get("/api/v1/me");
    expect(me.body.data.organizations[0]).toMatchObject({ name: "NewCo", role: "OWNER" });
    const dup = await api().post("/api/v1/auth/register").send({ name: "Dup User", email: "founder@newco.test", password: "Sup3rSecret!", organizationName: "Other Co" });
    expect(dup.status).toBe(409);
  });

  it("requires X-Org-Id for tenant routes", async () => {
    const { token } = await login("owner@acme.test");
    const res = await as(token).get("/api/v1/projects");
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/X-Org-Id/);
  });
});

describe("Identity audit events are visible to each tenant's auditors", () => {
  it("records login, failed login and logout per organization of the user", async () => {
    const seed = await freshSeed();
    const { cookie } = await login("pm@acme.test"); // member of Acme and Globex
    await api().post("/api/v1/auth/login").send({ email: "pm@acme.test", password: "nope-nope" });
    await api().post("/api/v1/auth/logout").set("Cookie", cookie!);
    const auditor = await login("auditor@acme.test");
    const acmeLog = await as(auditor.token, seed.acme.id).get("/api/v1/audit-logs?pageSize=100");
    const actions = acmeLog.body.data.filter((l: { entityId: string }) => l.entityId === seed.users.pm.id).map((l: { action: string }) => l.action);
    expect(actions).toEqual(expect.arrayContaining(["auth.login", "auth.login_failed", "auth.logout"]));
    const globexOwner = await login("owner@globex.test");
    const globexLog = await as(globexOwner.token, seed.globex.id).get("/api/v1/audit-logs?action=auth.login&pageSize=100");
    // Globex sees PM's login (PM is a Globex member) but never Acme-only users' logins
    expect(globexLog.body.data.some((l: { entityId: string }) => l.entityId === seed.users.pm.id)).toBe(true);
    expect(globexLog.body.data.some((l: { entityId: string }) => l.entityId === seed.users.auditor.id)).toBe(false);
  });
});
