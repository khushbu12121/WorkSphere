import IORedis from "ioredis";
import { env } from "../config/env";
import { logger } from "./logger";

let conn: IORedis | null = null;

/** Shared connection for BullMQ (maxRetriesPerRequest must be null for workers). */
export function redis(): IORedis {
  if (!conn) {
    conn = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: false, retryStrategy: (n) => Math.min(n * 500, 5000) });
    conn.on("error", (e) => logger.warn({ err: e.message }, "redis connection error"));
  }
  return conn;
}

export async function pingRedis(timeoutMs = 1000): Promise<boolean> {
  if (env.QUEUE_INLINE) return true;
  const t = new Promise<boolean>((r) => setTimeout(() => r(false), timeoutMs));
  const p = redis().ping().then((v) => v === "PONG").catch(() => false);
  return Promise.race([p, t]);
}

export async function closeRedis() {
  if (conn) await conn.quit().catch(() => undefined);
  conn = null;
}
