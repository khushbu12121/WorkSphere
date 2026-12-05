import { describe, it, expect, beforeAll } from "vitest";
import { as, freshSeed, login, api, type Seed } from "./helpers";
import { db } from "../src/db/client";
import { memberships, projects } from "../src/db/schema";
import { and, eq } from "drizzle-orm";

let seed: Seed;
let acme: string;
const tok: Record<string, string> = {};

describe("Role-based access control", () => {
  beforeAll(async () => {
    seed = await freshSeed();
    acme = seed.acme.id;
    for (const u of ["owner@acme.test", "pm@acme.test", "dev1@acme.test", "auditor@acme.test", "admin@worksphere.test"]) tok[u] = (await login(u)).token;
  });

  it("members cannot create projects (403); project managers can (201)", async () => {
    const body = { name: "Secret Project", key: "SEC" };
    const m = await as(tok["dev1@acme.test"], acme).post("/api/v1/projects").send(body);
    expect(m.status).toBe(403);
    expect(m.body.error.code).toBe("FORBIDDEN");
    const pm = await as(tok["pm@acme.test"], acme).post("/api/v1/projects").send(body);
    expect(pm.status).toBe(201);
  });

  it("auditors are read-only: can read projects & audit logs, cannot create tasks or comment", async () => {
    const a = as(tok["auditor@acme.test"], acme);
    expect((await a.get("/api/v1/projects")).status).toBe(200);
    expect((await a.get("/api/v1/audit-logs")).status).toBe(200);
    const [p] = await db.select().from(projects).where(eq(projects.orgId, acme)).limit(1);
    expect((await a.post("/api/v1/tasks").send({ projectId: p.id, title: "Auditor task" })).status).toBe(403);
    expect((await a.post(`/api/v1/projects/${p.id}/comments`).send({ body: "hi" })).status).toBe(403);
  });

  it("members and PMs cannot read the audit log", async () => {
    expect((await as(tok["dev1@acme.test"], acme).get("/api/v1/audit-logs")).status).toBe(403);
    expect((await as(tok["pm@acme.test"], acme).get("/api/v1/audit-logs")).status).toBe(403);
  });

  it("resource-level check: a PM cannot edit a project managed by someone else", async () => {
    const [ownerProject] = await db.select().from(projects).where(and(eq(projects.orgId, acme), eq(projects.key, "DATA")));
    const res = await as(tok["pm@acme.test"], acme).patch(`/api/v1/projects/${ownerProject.id}`).send({ name: "Hijacked" });
    expect(res.status).toBe(403);
    const own = await as(tok["owner@acme.test"], acme).patch(`/api/v1/projects/${ownerProject.id}`).send({ name: "Data Platform Migration v2" });
    expect(own.status).toBe(200);
  });

  it("a member cannot create tasks in a project they do not belong to", async () => {
    const [data] = await db.select().from(projects).where(and(eq(projects.orgId, acme), eq(projects.key, "DATA"))); // dev1 not a member
    const res = await as(tok["dev1@acme.test"], acme).post("/api/v1/tasks").send({ projectId: data.id, title: "Sneaky task" });
    expect(res.status).toBe(403);
  });

  it("only owners change roles; role change is audited; last owner cannot be demoted", async () => {
    const dev1 = seed.users.dev1.id;
    expect((await as(tok["pm@acme.test"], acme).patch(`/api/v1/org/members/${dev1}`).send({ role: "PROJECT_MANAGER" })).status).toBe(403);
    const ok = await as(tok["owner@acme.test"], acme).patch(`/api/v1/org/members/${dev1}`).send({ role: "PROJECT_MANAGER" });
    expect(ok.status).toBe(200);
    const [m] = await db.select().from(memberships).where(and(eq(memberships.orgId, acme), eq(memberships.userId, dev1)));
    expect(m.role).toBe("PROJECT_MANAGER");
    const logs = await as(tok["auditor@acme.test"], acme).get("/api/v1/audit-logs?action=member.role_changed");
    expect(logs.body.data[0].metadata).toMatchObject({ from: "MEMBER", to: "PROJECT_MANAGER" });
    const last = await as(tok["owner@acme.test"], acme).patch(`/api/v1/org/members/${seed.users.owner.id}`).send({ role: "MEMBER" });
    expect(last.status).toBe(409);
    await as(tok["owner@acme.test"], acme).patch(`/api/v1/org/members/${dev1}`).send({ role: "MEMBER" });
  });

  it("role changes take effect immediately (membership checked per request)", async () => {
    const t = tok["dev1@acme.test"];
    await as(tok["owner@acme.test"], acme).patch(`/api/v1/org/members/${seed.users.dev1.id}`).send({ role: "AUDITOR" });
    const [p] = await db.select().from(projects).where(and(eq(projects.orgId, acme), eq(projects.key, "WEB")));
    expect((await as(t, acme).post("/api/v1/tasks").send({ projectId: p.id, title: "Should fail now" })).status).toBe(403);
    await as(tok["owner@acme.test"], acme).patch(`/api/v1/org/members/${seed.users.dev1.id}`).send({ role: "MEMBER" });
  });

  it("platform-admin console is restricted to platform administrators", async () => {
    expect((await as(tok["owner@acme.test"]).get("/api/v1/admin/organizations")).status).toBe(403);
    const res = await as(tok["admin@worksphere.test"]).get("/api/v1/admin/organizations");
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThanOrEqual(3);
  });

  it("invitation flow: PM invites → invitee accepts → member with invited role", async () => {
    const inv = await as(tok["pm@acme.test"], acme).post("/api/v1/org/invitations").send({ email: "newbie@acme.test", role: "MEMBER" });
    expect(inv.status).toBe(201);
    const token = inv.body.data.inviteUrl.split("/invite/")[1];
    const preview = await api().get(`/api/v1/auth/invitations/${token}`);
    expect(preview.body.data).toMatchObject({ email: "newbie@acme.test", organizationName: "Acme Labs", accountExists: false });
    const acc = await api().post("/api/v1/auth/accept-invite").send({ token, name: "New Bie", password: "Welcome123!" });
    expect(acc.status).toBe(200);
    const me = await as(acc.body.data.accessToken).get("/api/v1/me");
    expect(me.body.data.organizations).toEqual([expect.objectContaining({ name: "Acme Labs", role: "MEMBER" })]);
    // token is single-use
    expect((await api().post("/api/v1/auth/accept-invite").send({ token, name: "Again", password: "Welcome123!" })).status).toBe(400);
  });

  it("PMs cannot invite owners (least privilege)", async () => {
    const r = await as(tok["pm@acme.test"], acme).post("/api/v1/org/invitations").send({ email: "boss@acme.test", role: "OWNER" });
    expect(r.status).toBe(403);
  });
});
