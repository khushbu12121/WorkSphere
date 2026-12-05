import { Queue } from "bullmq";
import { and, eq, inArray, lt } from "drizzle-orm";
import { env } from "../config/env";
import { db, type DbOrTx } from "../db/client";
import { jobRecords } from "../db/schema";
import { chaos } from "../lib/chaos";
import { logger } from "../lib/logger";
import { inc } from "../lib/metrics";
import { redis } from "../lib/redis";

export const QUEUES = ["notifications", "email", "reminders", "analytics"] as const;
export type QueueName = (typeof QUEUES)[number];
export const MAX_ATTEMPTS: Record<QueueName, number> = { notifications: 5, email: 5, reminders: 3, analytics: 3 };

export interface JobSpec {
  queue: QueueName;
  name: string;
  /** Deterministic idempotency key — same business event ⇒ same key ⇒ processed at most once. */
  key: string;
  payload: Record<string, unknown>;
  orgId?: string | null;
}

const queues = new Map<QueueName, Queue>();
export function getQueue(name: QueueName) {
  let q = queues.get(name);
  if (!q) {
    q = new Queue(name, { connection: redis(), defaultJobOptions: { removeOnComplete: 1000, removeOnFail: 5000 } });
    queues.set(name, q);
  }
  return q;
}

/**
 * Transactional outbox: persist the job in the SAME transaction as the business change.
 * Duplicate keys are ignored, so re-running a request or a workflow never creates a second job.
 */
export async function stageJob(tx: DbOrTx, spec: JobSpec) {
  await tx.insert(jobRecords)
    .values({ queue: spec.queue, name: spec.name, idempotencyKey: spec.key, payload: spec.payload, orgId: spec.orgId ?? null })
    .onConflictDoNothing({ target: jobRecords.idempotencyKey });
  return spec.key;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("redis timeout")), ms))]);
}

type InlineRunner = (keys: string[]) => Promise<void>;
let inlineRunner: InlineRunner | null = null;
export function setInlineRunner(fn: InlineRunner) { inlineRunner = fn; }

/**
 * After commit: push staged jobs to BullMQ using the idempotency key as the BullMQ jobId
 * (BullMQ refuses duplicate jobIds). If Redis is unavailable the row stays PENDING and the
 * sweeper re-dispatches it later — the API request itself still succeeds.
 */
export async function dispatch(keys: string[]) {
  if (!keys.length) return;
  if (env.QUEUE_INLINE) {
    if (inlineRunner) await inlineRunner(keys);
    return;
  }
  const rows = await db.select().from(jobRecords).where(and(inArray(jobRecords.idempotencyKey, keys), eq(jobRecords.status, "PENDING")));
  for (const row of rows) {
    try {
      if (chaos.redisDown) throw new Error("Simulated Redis outage");
      await withTimeout(getQueue(row.queue as QueueName).add(row.name, { ...(row.payload as object), __key: row.idempotencyKey }, {
        jobId: row.idempotencyKey.replace(/:/g, "_"),
        attempts: MAX_ATTEMPTS[row.queue as QueueName] ?? 3,
        backoff: { type: "exponential", delay: 2000 },
      }), 1500);
      await db.update(jobRecords).set({ enqueuedAt: new Date() }).where(eq(jobRecords.id, row.id));
      inc("jobs_enqueued_total", { queue: row.queue });
    } catch (e) {
      inc("jobs_enqueue_failures_total", { queue: row.queue });
      logger.warn({ key: row.idempotencyKey, err: (e as Error).message }, "enqueue failed — job left PENDING in outbox for sweeper");
    }
  }
}

/**
 * Manual recovery of a dead-lettered job: BullMQ keeps failed jobs (for inspection) under the same jobId,
 * which would make a plain re-add a no-op — so the old failed copy is removed first, then re-dispatched.
 */
export async function requeue(key: string) {
  if (!env.QUEUE_INLINE) {
    const [row] = await db.select().from(jobRecords).where(eq(jobRecords.idempotencyKey, key));
    if (row) {
      try {
        const old = await withTimeout(getQueue(row.queue as QueueName).getJob(key.replace(/:/g, "_")), 1500);
        if (old && (await old.isFailed())) await old.remove();
      } catch (e) {
        logger.warn({ key, err: (e as Error).message }, "could not clear failed job copy");
      }
    }
  }
  await dispatch([key]);
}

/** Recovery path: re-dispatch outbox rows that never reached Redis (or were lost on restart). */
export async function sweepPending(olderThanMs = 30_000) {
  const cutoff = new Date(Date.now() - olderThanMs);
  const rows = await db.select({ key: jobRecords.idempotencyKey }).from(jobRecords)
    .where(and(eq(jobRecords.status, "PENDING"), lt(jobRecords.createdAt, cutoff))).limit(500);
  await dispatch(rows.map((r) => r.key));
  return rows.length;
}

export async function closeQueues() {
  await Promise.all([...queues.values()].map((q) => q.close().catch(() => undefined)));
  queues.clear();
}
