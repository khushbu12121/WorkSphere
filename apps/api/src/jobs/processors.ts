import { and, eq, inArray, lt, ne } from "drizzle-orm";
import { db } from "../db/client";
import { jobRecords, notifications, tasks, users } from "../db/schema";
import { sendEmail } from "../integrations/email";
import { logger } from "../lib/logger";
import { inc } from "../lib/metrics";
import { toUser } from "../lib/realtime";
import { MAX_ATTEMPTS, dispatch, stageJob, type QueueName } from "./queue";

export interface NotifyPayload {
  orgId: string;
  userId: string;
  type: string;
  title: string;
  body?: string;
  link?: string;
  email?: boolean;
}

/**
 * Creates the in-app notification. The unique idempotency key on `notifications` means a retried
 * or duplicated job can never create a second row (INSERT … ON CONFLICT DO NOTHING).
 */
export async function processNotification(key: string, p: NotifyPayload) {
  const inserted = await db.insert(notifications)
    .values({ orgId: p.orgId, userId: p.userId, type: p.type, title: p.title, body: p.body ?? null, link: p.link ?? null, idempotencyKey: key })
    .onConflictDoNothing({ target: notifications.idempotencyKey })
    .returning();
  if (!inserted.length) {
    inc("notifications_deduplicated_total");
    logger.info({ key }, "duplicate notification suppressed");
    return { created: false };
  }
  await toUser(p.userId, "notification:new", inserted[0]);
  if (p.email) {
    const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, p.userId));
    if (u) {
      const k = await stageJob(db, { queue: "email", name: "send", key: `${key}:email`, orgId: p.orgId, payload: { to: u.email, subject: p.title, text: p.body ?? p.title } });
      await dispatch([k]);
    }
  }
  return { created: true };
}

export async function processEmail(_key: string, p: { to: string; subject: string; text: string }) {
  await sendEmail(p); // throws on provider failure → retried with exponential backoff
  return { sent: true };
}

/** Finds overdue, unfinished tasks and fires the TASK_OVERDUE workflow (idempotent per task per day). */
export async function processOverdueScan() {
  const { runWorkflows } = await import("../modules/workflows/engine");
  const overdue = await db.select().from(tasks)
    .where(and(lt(tasks.dueDate, new Date()), ne(tasks.status, "DONE"))).limit(1000);
  let fired = 0;
  for (const t of overdue) {
    const keys = await db.transaction((tx) => runWorkflows(tx, { orgId: t.orgId, trigger: "TASK_OVERDUE", task: t, actorId: null }));
    await dispatch(keys);
    fired += keys.length;
  }
  return { overdue: overdue.length, jobs: fired };
}

export async function processAnalyticsSnapshot(p: { orgId: string }) {
  const { computeDashboard } = await import("../modules/dashboard/service");
  const { redis } = await import("../lib/redis");
  const snap = await computeDashboard(p.orgId);
  await redis().set(`analytics:dashboard:${p.orgId}`, JSON.stringify(snap), "EX", 300);
  return { cached: true };
}

const handlers: Record<string, (key: string, payload: any) => Promise<unknown>> = {
  "notifications:notify": processNotification,
  "email:send": processEmail,
  "reminders:overdue-scan": () => processOverdueScan(),
  "analytics:snapshot": (_k, p) => processAnalyticsSnapshot(p),
};

/**
 * Wraps every job: skips work already completed (safe across worker restarts and duplicate
 * deliveries), records attempts/errors in the job ledger and moves exhausted jobs to DEAD
 * (dead-letter) for controlled recovery via POST /api/v1/admin/jobs/:id/retry.
 */
export async function runJob(queue: QueueName, name: string, key: string, payload: unknown, attempt: number) {
  const [rec] = await db.select().from(jobRecords).where(eq(jobRecords.idempotencyKey, key));
  if (rec?.status === "COMPLETED") {
    inc("jobs_skipped_duplicate_total", { queue });
    return { skipped: true };
  }
  const handler = handlers[`${queue}:${name}`];
  if (!handler) throw new Error(`No handler for ${queue}:${name}`);
  try {
    const result = await handler(key, payload);
    if (rec) await db.update(jobRecords).set({ status: "COMPLETED", attempts: attempt, completedAt: new Date(), lastError: null }).where(eq(jobRecords.id, rec.id));
    inc("jobs_completed_total", { queue });
    return result;
  } catch (e) {
    const msg = (e as Error).message;
    const dead = attempt >= (MAX_ATTEMPTS[queue] ?? 3);
    if (rec) await db.update(jobRecords).set({ status: dead ? "DEAD" : "FAILED", attempts: attempt, lastError: msg.slice(0, 500) }).where(eq(jobRecords.id, rec.id));
    inc(dead ? "jobs_dead_total" : "jobs_failed_attempts_total", { queue });
    logger.warn({ key, queue, attempt, dead, err: msg }, "job attempt failed");
    throw e;
  }
}

/** Test/dev mode without Redis: execute staged jobs synchronously with bounded retries. */
export async function runInline(keys: string[]) {
  const rows = await db.select().from(jobRecords).where(and(inArray(jobRecords.idempotencyKey, keys), inArray(jobRecords.status, ["PENDING", "FAILED"])));
  for (const r of rows) {
    const max = MAX_ATTEMPTS[r.queue as QueueName] ?? 3;
    for (let a = r.attempts + 1; a <= max; a++) {
      try { await runJob(r.queue as QueueName, r.name, r.idempotencyKey, r.payload, a); break; } catch { /* retry */ }
    }
  }
}
