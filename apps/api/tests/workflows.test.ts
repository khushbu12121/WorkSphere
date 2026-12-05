import { describe, it, expect, beforeAll } from "vitest";
import { and, eq } from "drizzle-orm";
import { as, freshSeed, login, type Seed } from "./helpers";
import { db } from "../src/db/client";
import { activityEvents, notifications, projects } from "../src/db/schema";

let seed: Seed;
let ownerTok: string, devTok: string, pmTok: string;
let web: typeof projects.$inferSelect;

describe("Workflow automation & notifications", () => {
  beforeAll(async () => {
    seed = await freshSeed();
    ownerTok = (await login("owner@acme.test")).token;
    devTok = (await login("dev1@acme.test")).token;
    pmTok = (await login("pm@acme.test")).token;
    [web] = await db.select().from(projects).where(and(eq(projects.orgId, seed.acme.id), eq(projects.key, "WEB")));
  });

  const rule = async (trigger: string, action: string) =>
    (await as(ownerTok, seed.acme.id).get("/api/v1/workflows")).body.data.find((r: { trigger: string; action: string }) => r.trigger === trigger && r.action === action);

  it("lists default rules; members can view but not toggle", async () => {
    const res = await as(devTok, seed.acme.id).get("/api/v1/workflows");
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBe(6);
    expect((await as(devTok, seed.acme.id).patch(`/api/v1/workflows/${res.body.data[0].id}`).send({ enabled: false })).status).toBe(403);
  });

  it("disabling NOTIFY_ASSIGNEE on TASK_CREATED stops the notification; re-enabling restores it", async () => {
    const r = await rule("TASK_CREATED", "NOTIFY_ASSIGNEE");
    expect((await as(ownerTok, seed.acme.id).patch(`/api/v1/workflows/${r.id}`).send({ enabled: false })).body.data.enabled).toBe(false);
    const t1 = await as(pmTok, seed.acme.id).post("/api/v1/tasks").send({ projectId: web.id, title: "Silent task", assigneeId: seed.users.dev2.id });
    let n = await db.select().from(notifications).where(eq(notifications.userId, seed.users.dev2.id));
    expect(n.some((x) => x.title.includes("Silent task"))).toBe(false);

    await as(ownerTok, seed.acme.id).patch(`/api/v1/workflows/${r.id}`).send({ enabled: true });
    await as(pmTok, seed.acme.id).post("/api/v1/tasks").send({ projectId: web.id, title: "Loud task", assigneeId: seed.users.dev2.id });
    n = await db.select().from(notifications).where(eq(notifications.userId, seed.users.dev2.id));
    expect(n.some((x) => x.title.includes("Loud task"))).toBe(true);
    expect(t1.status).toBe(201);
  });

  it("RECORD_ACTIVITY rule writes a workflow timeline entry on status change", async () => {
    const t = await as(pmTok, seed.acme.id).post("/api/v1/tasks").send({ projectId: web.id, title: "Status flow" });
    await as(pmTok, seed.acme.id).patch(`/api/v1/tasks/${t.body.data.id}`).send({ version: 1, status: "IN_REVIEW" });
    const evs = await db.select().from(activityEvents).where(and(eq(activityEvents.taskId, t.body.data.id), eq(activityEvents.type, "workflow.status_changed")));
    expect(evs).toHaveLength(1);
    expect(evs[0].payload).toMatchObject({ from: "TODO", to: "IN_REVIEW" });
  });

  it("assignee is notified when someone else changes status, not when they change it themselves", async () => {
    const t = await as(pmTok, seed.acme.id).post("/api/v1/tasks").send({ projectId: web.id, title: "Notify me", assigneeId: seed.users.dev1.id });
    await as(devTok, seed.acme.id).patch(`/api/v1/tasks/${t.body.data.id}`).send({ version: 1, status: "IN_PROGRESS" });
    await as(pmTok, seed.acme.id).patch(`/api/v1/tasks/${t.body.data.id}`).send({ version: 2, status: "IN_REVIEW" });
    const ns = (await db.select().from(notifications).where(and(eq(notifications.userId, seed.users.dev1.id), eq(notifications.type, "TASK_STATUS_CHANGED"))))
      .filter((x) => x.title.includes("Notify me"));
    expect(ns).toHaveLength(1);
    expect(ns[0].title).toMatch(/IN REVIEW/);
  });

  it("notification API: unread count, mark read, mark all read", async () => {
    const c = await as(devTok, seed.acme.id).get("/api/v1/notifications/unread-count");
    expect(c.body.data.count).toBeGreaterThan(0);
    const list = await as(devTok, seed.acme.id).get("/api/v1/notifications?unread=true");
    expect(list.body.data[0].idempotencyKey).toBeUndefined();
    await as(devTok, seed.acme.id).post(`/api/v1/notifications/${list.body.data[0].id}/read`);
    const c2 = await as(devTok, seed.acme.id).get("/api/v1/notifications/unread-count");
    expect(c2.body.data.count).toBe(c.body.data.count - 1);
    await as(devTok, seed.acme.id).post("/api/v1/notifications/read-all");
    expect((await as(devTok, seed.acme.id).get("/api/v1/notifications/unread-count")).body.data.count).toBe(0);
  });

  it("users never see other users' notifications", async () => {
    const pmList = await as(pmTok, seed.acme.id).get("/api/v1/notifications?pageSize=100");
    expect(pmList.body.data.every((n: { userId: string }) => n.userId === seed.users.pm.id)).toBe(true);
    const devN = (await db.select().from(notifications).where(eq(notifications.userId, seed.users.dev1.id)))[0];
    expect((await as(pmTok, seed.acme.id).post(`/api/v1/notifications/${devN.id}/read`)).status).toBe(404);
  });
});
