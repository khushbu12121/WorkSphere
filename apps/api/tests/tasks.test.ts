import { describe, it, expect, beforeAll } from "vitest";
import { and, eq } from "drizzle-orm";
import { as, freshSeed, login, type Seed } from "./helpers";
import { db } from "../src/db/client";
import { activityEvents, notifications, projects, tasks } from "../src/db/schema";

let seed: Seed;
let acme: string;
let pmTok: string, devTok: string, dev2Tok: string;
let web: typeof projects.$inferSelect;

describe("Projects & tasks", () => {
  beforeAll(async () => {
    seed = await freshSeed();
    acme = seed.acme.id;
    pmTok = (await login("pm@acme.test")).token;
    devTok = (await login("dev1@acme.test")).token;
    dev2Tok = (await login("dev2@acme.test")).token;
    [web] = await db.select().from(projects).where(and(eq(projects.orgId, acme), eq(projects.key, "WEB")));
  });

  it("creates a project with members and validates input", async () => {
    const bad = await as(pmTok, acme).post("/api/v1/projects").send({ name: "X", key: "lower", startDate: "2027-01-10", dueDate: "2027-01-01" });
    expect(bad.status).toBe(422);
    const res = await as(pmTok, acme).post("/api/v1/projects").send({ name: "Billing Revamp", key: "BILL", status: "ACTIVE", memberIds: [seed.users.dev1.id], dueDate: "2027-06-30" });
    expect(res.status).toBe(201);
    const detail = await as(pmTok, acme).get(`/api/v1/projects/${res.body.data.id}`);
    expect(detail.body.data.members.map((m: { email: string }) => m.email).sort()).toEqual(["dev1@acme.test", "pm@acme.test"]);
    const dup = await as(pmTok, acme).post("/api/v1/projects").send({ name: "Billing again", key: "BILL" });
    expect(dup.status).toBe(409);
  });

  it("lists projects with pagination + search", async () => {
    const res = await as(pmTok, acme).get("/api/v1/projects?pageSize=2&page=1");
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.meta).toMatchObject({ page: 1, pageSize: 2 });
    expect(res.body.meta.total).toBeGreaterThanOrEqual(6);
    const s = await as(pmTok, acme).get("/api/v1/projects?search=mobile");
    expect(s.body.data.map((p: { key: string }) => p.key)).toEqual(["MOB"]);
    expect((await as(pmTok, acme).get("/api/v1/projects?pageSize=500")).status).toBe(422);
  });

  it("creates a task: numbering, activity, and assignee notification via workflow", async () => {
    const res = await as(pmTok, acme).post("/api/v1/tasks").send({ projectId: web.id, title: "Build hero section", assigneeId: seed.users.dev1.id, priority: "HIGH", labels: ["frontend", "frontend"] });
    expect(res.status).toBe(201);
    expect(res.body.data.number).toBe(19);
    expect(res.body.data.version).toBe(1);
    expect(res.body.data.labels).toEqual(["frontend"]);
    const n = await db.select().from(notifications).where(and(eq(notifications.userId, seed.users.dev1.id), eq(notifications.type, "TASK_ASSIGNED")));
    expect(n.some((x) => x.title.includes("Build hero section"))).toBe(true);
    const act = await as(devTok, acme).get(`/api/v1/tasks/${res.body.data.id}/activity`);
    expect(act.body.data.map((a: { type: string }) => a.type)).toContain("task.created");
  });

  it("rejects assigning a non-project-member", async () => {
    const res = await as(pmTok, acme).post("/api/v1/tasks").send({ projectId: web.id, title: "Nope", assigneeId: seed.users.auditor.id });
    expect(res.status).toBe(400);
  });

  it("filters, searches and sorts tasks", async () => {
    const urgent = await as(pmTok, acme).get(`/api/v1/tasks?projectId=${web.id}&priority=URGENT&pageSize=100`);
    expect(urgent.body.data.every((t: { priority: string }) => t.priority === "URGENT")).toBe(true);
    const mine = await as(devTok, acme).get("/api/v1/tasks?assigneeId=me&pageSize=100");
    expect(mine.body.data.every((t: { assigneeId: string }) => t.assigneeId === seed.users.dev1.id)).toBe(true);
    const overdue = await as(pmTok, acme).get("/api/v1/tasks?overdue=true&pageSize=100");
    expect(overdue.body.data.every((t: { status: string; dueDate: string }) => t.status !== "DONE" && new Date(t.dueDate) < new Date())).toBe(true);
    const sorted = await as(pmTok, acme).get(`/api/v1/tasks?projectId=${web.id}&sort=-priority&pageSize=100`);
    const rank = { URGENT: 4, HIGH: 3, MEDIUM: 2, LOW: 1 } as Record<string, number>;
    const ranks = sorted.body.data.map((t: { priority: string }) => rank[t.priority]);
    expect([...ranks].sort((a, b) => b - a)).toEqual(ranks);
    const search = await as(pmTok, acme).get("/api/v1/tasks?search=hero");
    expect(search.body.data[0].title).toBe("Build hero section");
    expect((await as(pmTok, acme).get("/api/v1/tasks?status=WHATEVER")).status).toBe(422);
  });

  it("subtasks, comments and attachments (upload, download, type allow-list)", async () => {
    const [t] = await db.select().from(tasks).where(and(eq(tasks.projectId, web.id), eq(tasks.title, "Build hero section")));
    const st = await as(devTok, acme).post(`/api/v1/tasks/${t.id}/subtasks`).send({ title: "Write copy" });
    expect(st.status).toBe(201);
    expect((await as(devTok, acme).patch(`/api/v1/subtasks/${st.body.data.id}`).send({ done: true })).body.data.done).toBe(true);
    const c = await as(pmTok, acme).post(`/api/v1/tasks/${t.id}/comments`).send({ body: "Please use the new brand colours" });
    expect(c.status).toBe(201);
    const up = await as(devTok, acme).post(`/api/v1/tasks/${t.id}/attachments`).attach("file", Buffer.from("hello world"), { filename: "notes.txt", contentType: "text/plain" });
    expect(up.status).toBe(201);
    const dl = await as(pmTok, acme).get(`/api/v1/attachments/${up.body.data.id}/download`);
    expect(dl.status).toBe(200);
    expect(dl.text ?? dl.body.toString()).toBe("hello world");
    const exe = await as(devTok, acme).post(`/api/v1/tasks/${t.id}/attachments`).attach("file", Buffer.from("MZ"), { filename: "evil.exe", contentType: "application/x-msdownload" });
    expect(exe.status).toBe(400);
    const detail = await as(devTok, acme).get(`/api/v1/tasks/${t.id}`);
    expect(detail.body.data.subtasks).toHaveLength(1);
    expect(detail.body.data.attachments).toHaveLength(1);
    expect(detail.headers.etag).toBe(`"${detail.body.data.version}"`);
    const types = (await as(devTok, acme).get(`/api/v1/tasks/${t.id}/activity`)).body.data.map((a: { type: string }) => a.type);
    expect(types).toEqual(expect.arrayContaining(["subtask.created", "subtask.completed", "task.commented", "attachment.added"]));
  });

  it("updating a task increments version and records field-level history", async () => {
    const [t] = await db.select().from(tasks).where(and(eq(tasks.projectId, web.id), eq(tasks.title, "Build hero section")));
    const res = await as(devTok, acme).patch(`/api/v1/tasks/${t.id}`).send({ version: t.version, status: "IN_PROGRESS", priority: "URGENT" });
    expect(res.status).toBe(200);
    expect(res.body.data.version).toBe(t.version + 1);
    expect(res.body.data.startedAt).toBeTruthy();
    const [ev] = await db.select().from(activityEvents).where(and(eq(activityEvents.taskId, t.id), eq(activityEvents.type, "task.updated")));
    expect((ev.payload as { changes: Record<string, unknown> }).changes).toMatchObject({ status: { from: "TODO", to: "IN_PROGRESS" }, priority: { from: "HIGH", to: "URGENT" } });
  });

  it("requires a version for updates", async () => {
    const [t] = await db.select().from(tasks).where(eq(tasks.projectId, web.id)).limit(1);
    const res = await as(pmTok, acme).patch(`/api/v1/tasks/${t.id}`).send({ title: "No version" });
    expect(res.status).toBe(400);
  });

  it("completing a task updates project progress via the workflow rule", async () => {
    const before = (await as(pmTok, acme).get(`/api/v1/projects/${web.id}`)).body.data.progress;
    const open = await db.select().from(tasks).where(and(eq(tasks.projectId, web.id), eq(tasks.status, "TODO")));
    for (const t of open) await as(pmTok, acme).patch(`/api/v1/tasks/${t.id}`).send({ version: t.version, status: "DONE" });
    const after = (await as(pmTok, acme).get(`/api/v1/projects/${web.id}`)).body.data.progress;
    expect(after).toBeGreaterThan(before);
    const [{ total, done }] = await db.execute<{ total: number; done: number }>(
      `select count(*)::int total, count(*) filter (where status='DONE')::int done from tasks where project_id='${web.id}'` as never).then((r) => r.rows);
    expect(after).toBe(Math.round((done / total) * 100));
  });

  it("milestone completion notifies the project manager (workflow)", async () => {
    const ownerTok = (await login("owner@acme.test")).token;
    const ms = (await as(ownerTok, acme).get(`/api/v1/projects/${web.id}/milestones`)).body.data.find((m: { status: string }) => m.status === "OPEN");
    const res = await as(ownerTok, acme).patch(`/api/v1/milestones/${ms.id}`).send({ status: "COMPLETED" });
    expect(res.status).toBe(200);
    const n = await db.select().from(notifications).where(and(eq(notifications.userId, seed.users.pm.id), eq(notifications.type, "MILESTONE_COMPLETED")));
    expect(n.some((x) => x.title.includes(ms.name))).toBe(true);
  });

  it("members cannot delete tasks; PMs can (and activity keeps the deletion record)", async () => {
    const [t] = await db.select().from(tasks).where(eq(tasks.projectId, web.id)).limit(1);
    expect((await as(dev2Tok, acme).delete(`/api/v1/tasks/${t.id}`)).status).toBe(403);
    expect((await as(pmTok, acme).delete(`/api/v1/tasks/${t.id}`)).status).toBe(204);
    const evs = await db.select().from(activityEvents).where(and(eq(activityEvents.taskId, t.id), eq(activityEvents.type, "task.deleted")));
    expect(evs).toHaveLength(1);
  });

  it("exports an iCalendar feed", async () => {
    const res = await as(pmTok, acme).get(`/api/v1/projects/${web.id}/calendar.ics`);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/calendar/);
    expect(res.text).toMatch(/BEGIN:VCALENDAR/);
    expect(res.text).toMatch(/SUMMARY:\[WEB-/);
  });
});
