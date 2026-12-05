import { describe, it, expect, beforeAll } from "vitest";
import { and, eq } from "drizzle-orm";
import { as, freshSeed, login, type Seed } from "./helpers";
import { db } from "../src/db/client";
import { notifications, projects, tasks } from "../src/db/schema";

/**
 * Critical security requirement: Organization A must never access Organization B's data.
 * Every attack below uses a valid Globex session against Acme resources.
 */
let seed: Seed;
let globexToken: string;
let acmeTask: typeof tasks.$inferSelect;
let acmeProject: typeof projects.$inferSelect;

describe("Tenant isolation (cross-tenant access attempts)", () => {
  beforeAll(async () => {
    seed = await freshSeed();
    globexToken = (await login("owner@globex.test")).token;
    [acmeProject] = await db.select().from(projects).where(eq(projects.orgId, seed.acme.id)).limit(1);
    [acmeTask] = await db.select().from(tasks).where(eq(tasks.orgId, seed.acme.id)).limit(1);
  });

  it("rejects spoofing the X-Org-Id header of an organization you are not a member of", async () => {
    const res = await as(globexToken, seed.acme.id).get("/api/v1/projects");
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/not a member/);
  });

  it("returns 404 (not the record) when reading another tenant's project or task by id", async () => {
    const g = as(globexToken, seed.globex.id);
    expect((await g.get(`/api/v1/projects/${acmeProject.id}`)).status).toBe(404);
    expect((await g.get(`/api/v1/tasks/${acmeTask.id}`)).status).toBe(404);
    expect((await g.get(`/api/v1/tasks/${acmeTask.id}/activity`)).status).toBe(404);
    expect((await g.get(`/api/v1/tasks/${acmeTask.id}/comments`)).status).toBe(404);
    expect((await g.get(`/api/v1/projects/${acmeProject.id}/calendar.ics`)).status).toBe(404);
  });

  it("cannot modify or delete another tenant's task, and the data is unchanged", async () => {
    const g = as(globexToken, seed.globex.id);
    expect((await g.patch(`/api/v1/tasks/${acmeTask.id}`).send({ version: acmeTask.version, title: "pwned" })).status).toBe(404);
    expect((await g.delete(`/api/v1/tasks/${acmeTask.id}`)).status).toBe(404);
    expect((await g.post(`/api/v1/tasks/${acmeTask.id}/comments`).send({ body: "x" })).status).toBe(404);
    const [after] = await db.select().from(tasks).where(eq(tasks.id, acmeTask.id));
    expect(after.title).toBe(acmeTask.title);
    expect(after.version).toBe(acmeTask.version);
  });

  it("cannot create a task inside another tenant's project", async () => {
    const res = await as(globexToken, seed.globex.id).post("/api/v1/tasks").send({ projectId: acmeProject.id, title: "Injected task" });
    expect(res.status).toBe(404);
    const rows = await db.select().from(tasks).where(and(eq(tasks.projectId, acmeProject.id), eq(tasks.title, "Injected task")));
    expect(rows).toHaveLength(0);
  });

  it("cannot assign another tenant's user or add them to a project", async () => {
    const [gp] = await db.select().from(projects).where(eq(projects.orgId, seed.globex.id)).limit(1);
    const res = await as(globexToken, seed.globex.id).post(`/api/v1/projects/${gp.id}/members`).send({ userId: seed.users.dev1.id });
    expect(res.status).toBe(400);
  });

  it("list endpoints only ever return the caller's organization data", async () => {
    const g = as(globexToken, seed.globex.id);
    const ps = await g.get("/api/v1/projects?pageSize=100");
    expect(ps.body.data.length).toBeGreaterThan(0);
    const globexProjects = await db.select({ id: projects.id }).from(projects).where(eq(projects.orgId, seed.globex.id));
    expect(ps.body.data.every((p: { id: string }) => globexProjects.some((x) => x.id === p.id))).toBe(true);
    const ts = await g.get("/api/v1/tasks?pageSize=100");
    expect(ts.body.data.every((t: { projectKey: string }) => ["ERP", "WH"].includes(t.projectKey))).toBe(true);
    const dash = await g.get("/api/v1/dashboard");
    const globexTaskCount = (await db.select().from(tasks).where(eq(tasks.orgId, seed.globex.id))).length;
    expect(dash.body.data.stats.totalTasks).toBe(globexTaskCount);
  });

  it("cannot mark another tenant's notification as read", async () => {
    const [n] = await db.select().from(notifications).where(eq(notifications.orgId, seed.acme.id)).limit(1);
    expect((await as(globexToken, seed.globex.id).post(`/api/v1/notifications/${n.id}/read`)).status).toBe(404);
  });

  it("a user in two orgs sees only the data of the org selected for the request", async () => {
    const { token } = await login("pm@acme.test");
    const inGlobex = await as(token, seed.globex.id).get("/api/v1/projects?pageSize=100");
    expect(inGlobex.body.data.map((p: { key: string }) => p.key).sort()).toEqual(["ERP", "WH"]);
    // In Globex the PM is only a MEMBER → cannot create projects there.
    expect((await as(token, seed.globex.id).post("/api/v1/projects").send({ name: "Nope", key: "NOPE" })).status).toBe(403);
  });

  it("cannot read another tenant's workflow rules or toggle them", async () => {
    const acmeRules = await as((await login("owner@acme.test")).token, seed.acme.id).get("/api/v1/workflows");
    const ruleId = acmeRules.body.data[0].id;
    expect((await as(globexToken, seed.globex.id).patch(`/api/v1/workflows/${ruleId}`).send({ enabled: false })).status).toBe(404);
  });
});
