/**
 * Background worker process (BullMQ). Run with `npm run worker`.
 * - notifications / email / reminders / analytics queues
 * - exponential-backoff retries, dead-letter (status DEAD) after max attempts
 * - outbox sweeper re-dispatches jobs staged while Redis was down
 * - graceful shutdown: waits for in-flight jobs, stalled jobs are re-delivered by BullMQ and
 *   skipped if the ledger already says COMPLETED.
 */
import { Worker } from "bullmq";
import { env } from "../config/env";
import { pool } from "../db/client";
import { followChaos } from "../lib/chaos";
import { logger } from "../lib/logger";
import { closeRedis, redis } from "../lib/redis";
import { QUEUES, closeQueues, getQueue, sweepPending, type QueueName } from "./queue";
import { runJob } from "./processors";


const workers = QUEUES.map((q) => new Worker(q, async (job) => {
  const { __key, ...payload } = job.data as Record<string, unknown> & { __key?: string };
  const key = __key ?? String(job.id);
  return runJob(q as QueueName, job.name, key, payload, job.attemptsMade + 1);
}, { connection: redis(), concurrency: 5 }));

for (const w of workers) {
  w.on("failed", (job, err) => logger.warn({ queue: w.name, jobId: job?.id, attempts: job?.attemptsMade, err: err.message }, "job failed"));
  w.on("completed", (job) => logger.info({ queue: w.name, jobId: job.id }, "job completed"));
}

async function scheduleRepeatables() {
  await getQueue("reminders").upsertJobScheduler("overdue-scan-every-15m", { every: 15 * 60 * 1000 }, { name: "overdue-scan", data: { __key: "overdue-scan" } });
}

const sweeper = setInterval(() => {
  sweepPending().then((n) => n && logger.info({ n }, "outbox sweeper re-dispatched jobs")).catch((e) => logger.warn({ err: e.message }, "sweeper failed"));
}, 15_000);

const chaosFollower = env.CHAOS_ENABLED ? followChaos() : null;

scheduleRepeatables().catch((e) => logger.warn({ err: e.message }, "could not schedule repeatable jobs"));
logger.info({ queues: QUEUES }, "worker started");

async function shutdown(sig: string) {
  logger.info({ sig }, "worker shutting down gracefully");
  clearInterval(sweeper);
  if (chaosFollower) clearInterval(chaosFollower);
  await Promise.all(workers.map((w) => w.close()));
  await closeQueues();
  await closeRedis();
  await pool.end();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
