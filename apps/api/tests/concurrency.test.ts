import { describe, it, expect, beforeAll } from "vitest";
import { and, eq } from "drizzle-orm";
import { as, freshSeed, login, type Seed } from "./helpers";
import { db } from "../src/db/client";
import { activityEvents, notifications, projects, tasks } from "../src/db/schema";

/**
 * Capstone: two users update the same task at nearly the same time.
 * Must: no silent overwrite, complete activity history, no duplicate notifications on retry.
 */
let seed: Seed;
let acme: string;
let pmTok: string, devTok: string;
let task: typeof tasks.$inferSelect;

describe("Capstone — concurrent task updates (optimistic concurrency control)", () => {
  beforeAll(async () => {
    seed = await freshSeed();
    acme = seed.acme.id;
    pmTok = (await login("pm@acme.test")).token;
    devTok = (await login("dev1@acme.test")).token;
    const [web] = await db.select().from(projects).where(and(eq(projects.orgId, acme), eq(projects.key, "WEB")));
    const res = await as(pmTok, acme).post("/api/v1/tasks").send({ projectId: web.id, title: "Shared task", assigneeId: seed.users.dev1.id });
    [task] = await db.select().from(tasks).where(eq(tasks.id, res.body.data.id));
  });

  it("stale update (version mismatch) returns 409 with the current state and does not overwrite", async () => {
    const first = await as(pmTok, acme).patch(`/api/v1/tasks/${task.id}`).send({ version: task.version, title: "Renamed by PM" });
    expect(first.status).toBe(200);
    const stale = await as(devTok, acme).patch(`/api/v1/tasks/${task.id}`).send({ version: task.version, title: "Renamed by dev" });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe("STALE_UPDATE");
    expect(stale.body.error.details).toMatchObject({ yourVersion: task.version, currentVersion: task.version + 1 });
    expect(stale.body.error.details.current.title).toBe("Renamed by PM");
    const [row] = await db.select().from(tasks).where(eq(tasks.id, task.id));
    expect(row.title).toBe("Renamed by PM");
  });

  it("If-Match header works as the version source", async () => {
    const [row] = await db.select().from(tasks).where(eq(tasks.id, task.id));
    const res = await as(devTok, acme).patch(`/api/v1/tasks/${task.id}`).set("If-Match", `"${row.version}"`).send({ priority: "HIGH" });
    expect(res.status).toBe(200);
    expect(res.headers.etag).toBe(`"${row.version + 1}"`);
  });

  it("truly simultaneous updates: exactly one wins, the other gets 409 — 10 rounds", async () => {
    for (let round = 0; round < 10; round++) {
      const [row] = await db.select().from(tasks).where(eq(tasks.id, task.id));
      const [a, b] = await Promise.all([
        as(pmTok, acme).patch(`/api/v1/tasks/${task.id}`).send({ version: row.version, status: round % 2 ? "IN_REVIEW" : "IN_PROGRESS" }),
        as(devTok, acme).patch(`/api/v1/tasks/${task.id}`).send({ version: row.version, status: "BLOCKED" }),
      ]);
      const codes = [a.status, b.status].sort();
      expect(codes).toEqual([200, 409]);
      const [after] = await db.select().from(tasks).where(eq(tasks.id, task.id));
      expect(after.version).toBe(row.version + 1);
      const winner = a.status === 200 ? a : b;
      expect(after.status).toBe(winner.body.data.status);
    }
  });

  it("activity history contains exactly one entry per successful update (complete & consistent)", async () => {
    const [row] = await db.select().from(tasks).where(eq(tasks.id, task.id));
    const evs = await db.select().from(activityEvents).where(and(eq(activityEvents.taskId, task.id), eq(activityEvents.type, "task.updated")));
    // version starts at 1, each successful change bumps it by one and writes one event
    expect(evs.length).toBe(row.version - 1);
    const versions = evs.map((e) => (e.payload as { version: number }).version).sort((x, y) => x - y);
    expect(versions).toEqual(Array.from({ length: row.version - 1 }, (_, i) => i + 2));
  });

  it("status-change notifications are not duplicated (one per version)", async () => {
    const ns = await db.select().from(notifications).where(and(eq(notifications.userId, seed.users.dev1.id), eq(notifications.type, "TASK_STATUS_CHANGED")));
    const keys = ns.map((n) => n.idempotencyKey);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
