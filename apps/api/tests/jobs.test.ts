import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { and, eq, like } from "drizzle-orm";
import { Worker } from "bullmq";
import { as, freshSeed, login, type Seed } from "./helpers";
import { env } from "../src/config/env";
import { db } from "../src/db/client";
import { jobRecords, notifications, projects, tasks } from "../src/db/schema";
import { chaos, resetChaos } from "../src/lib/chaos";
import { dispatch, getQueue, stageJob, sweepPending, closeQueues } from "../src/jobs/queue";
import { processOverdueScan, runJob, runInline } from "../src/jobs/processors";
import { redis, closeRedis } from "../src/lib/redis";
import { sentLog } from "../src/integrations/email";

let seed: Seed;
const notifyPayload = (s: Seed, title: string) => ({ orgId: s.acme.id, userId: s.users.dev1.id, type: "TEST", title });

describe("Background jobs: idempotency, retries, dead-letter, outbox recovery", () => {
  beforeAll(async () => { seed = await freshSeed(); });
  afterEach(() => resetChaos());

  it("processing the same notification job twice creates exactly one notification", async () => {
    const key = "test:dup:1";
    await stageJob(db, { queue: "notifications", name: "notify", key, payload: notifyPayload(seed, "Dup test") });
    await stageJob(db, { queue: "notifications", name: "notify", key, payload: notifyPayload(seed, "Dup test") }); // duplicate stage ignored
    expect((await db.select().from(jobRecords).where(eq(jobRecords.idempotencyKey, key))).length).toBe(1);
    await runJob("notifications", "notify", key, notifyPayload(seed, "Dup test"), 1);
    const second = await runJob("notifications", "notify", key, notifyPayload(seed, "Dup test"), 2);
    expect(second).toEqual({ skipped: true });
    expect((await db.select().from(notifications).where(eq(notifications.idempotencyKey, key))).length).toBe(1);
  });

  it("a retry after a crash *between* insert and ledger update still cannot duplicate (DB unique key)", async () => {
    const key = "test:dup:crash";
    await stageJob(db, { queue: "notifications", name: "notify", key, payload: notifyPayload(seed, "Crash test") });
    // Simulate: notification row written but the worker died before marking the job COMPLETED.
    await db.insert(notifications).values({ ...notifyPayload(seed, "Crash test"), idempotencyKey: key });
    const res = await runJob("notifications", "notify", key, notifyPayload(seed, "Crash test"), 2);
    expect(res).toEqual({ created: false });
    expect((await db.select().from(notifications).where(eq(notifications.idempotencyKey, key))).length).toBe(1);
    const [rec] = await db.select().from(jobRecords).where(eq(jobRecords.idempotencyKey, key));
    expect(rec.status).toBe("COMPLETED");
  });

  it("external email failure: retries with bounded attempts, then dead-letters; admin retry recovers", async () => {
    chaos.emailFailure = true;
    const key = "test:email:fail";
    await stageJob(db, { queue: "email", name: "send", key, payload: { to: "x@acme.test", subject: "Hello", text: "Body" } });
    await runInline([key]);
    let [rec] = await db.select().from(jobRecords).where(eq(jobRecords.idempotencyKey, key));
    expect(rec.status).toBe("DEAD");
    expect(rec.attempts).toBe(5);
    expect(rec.lastError).toMatch(/Simulated email provider outage/);

    chaos.emailFailure = false; // provider recovered
    const adminTok = (await login("admin@worksphere.test")).token;
    const r = await as(adminTok).post(`/api/v1/admin/jobs/${rec.id}/retry`);
    expect(r.status).toBe(200);
    [rec] = await db.select().from(jobRecords).where(eq(jobRecords.idempotencyKey, key));
    expect(rec.status).toBe("COMPLETED");
    expect(sentLog.filter((m) => m.subject === "Hello")).toHaveLength(1);
  });

  it("overdue scan creates at most one reminder per task per day, even when run twice", async () => {
    const r1 = await processOverdueScan();
    expect(r1.overdue).toBeGreaterThan(0);
    const count1 = (await db.select().from(notifications).where(eq(notifications.type, "TASK_OVERDUE"))).length;
    await processOverdueScan();
    const count2 = (await db.select().from(notifications).where(eq(notifications.type, "TASK_OVERDUE"))).length;
    expect(count2).toBe(count1);
    expect(count1).toBeGreaterThan(0);
  });

  describe("with real Redis/BullMQ", () => {
    it("Redis outage: request succeeds, job waits in the outbox, sweeper delivers it after recovery, exactly once", async () => {
      const prevInline = env.QUEUE_INLINE;
      (env as { QUEUE_INLINE: boolean }).QUEUE_INLINE = false;
      try {
        await getQueue("notifications").obliterate({ force: true });
        const pmTok = (await login("pm@acme.test")).token;
        const [web] = await db.select().from(projects).where(and(eq(projects.orgId, seed.acme.id), eq(projects.key, "WEB")));

        chaos.redisDown = true;
        const res = await as(pmTok, seed.acme.id).post("/api/v1/tasks").send({ projectId: web.id, title: "Created during Redis outage", assigneeId: seed.users.dev2.id });
        expect(res.status).toBe(201); // core business operation unaffected
        const [rec] = await db.select().from(jobRecords).where(like(jobRecords.idempotencyKey, `wf:TASK_CREATED:task:${res.body.data.id}%`));
        expect(rec.status).toBe("PENDING");
        expect(rec.enqueuedAt).toBeNull();

        chaos.redisDown = false; // Redis restored
        const worker = new Worker("notifications", async (job) => {
          const { __key, ...p } = job.data;
          return runJob("notifications", job.name, __key, p, job.attemptsMade + 1);
        }, { connection: redis() });
        expect(await sweepPending(0)).toBeGreaterThan(0);
        await sweepPending(0); // a second sweep must not create a second job/notification
        for (let i = 0; i < 50; i++) {
          const [r] = await db.select().from(jobRecords).where(eq(jobRecords.id, rec.id));
          if (r.status === "COMPLETED") break;
          await new Promise((r2) => setTimeout(r2, 100));
        }
        await worker.close();
        const [done] = await db.select().from(jobRecords).where(eq(jobRecords.id, rec.id));
        expect(done.status).toBe("COMPLETED");
        const ns = await db.select().from(notifications).where(eq(notifications.idempotencyKey, rec.idempotencyKey));
        expect(ns).toHaveLength(1);
      } finally {
        (env as { QUEUE_INLINE: boolean }).QUEUE_INLINE = prevInline;
        await closeQueues();
        await closeRedis();
      }
    });

    it("BullMQ rejects a duplicate enqueue of the same idempotency key", async () => {
      const prevInline = env.QUEUE_INLINE;
      (env as { QUEUE_INLINE: boolean }).QUEUE_INLINE = false;
      try {
        const q = getQueue("notifications");
        await q.obliterate({ force: true });
        const key = "test:bull:dup";
        await stageJob(db, { queue: "notifications", name: "notify", key, payload: notifyPayload(seed, "Bull dup") });
        await dispatch([key]);
        await dispatch([key]);
        expect(await q.getJobCountByTypes("waiting", "delayed", "active", "completed")).toBe(1);
      } finally {
        (env as { QUEUE_INLINE: boolean }).QUEUE_INLINE = prevInline;
        await closeQueues();
        await closeRedis();
      }
    });
  });

  it("job ledger is visible to platform admins only", async () => {
    const adminTok = (await login("admin@worksphere.test")).token;
    const res = await as(adminTok).get("/api/v1/admin/jobs?status=COMPLETED");
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect((await as((await login("owner@acme.test")).token).get("/api/v1/admin/jobs")).status).toBe(403);
  });

  it("tasks table untouched by job processing (sanity)", async () => {
    expect((await db.select().from(tasks)).length).toBeGreaterThan(0);
  });
});
