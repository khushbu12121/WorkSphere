import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "../config/env";
import { chaos } from "../lib/chaos";
import * as schema from "./schema";

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: 5000,
  statement_timeout: env.DB_STATEMENT_TIMEOUT_MS,
});

// Incident drill hook: injects artificial latency in front of every DB query when enabled.
const originalQuery = pool.query.bind(pool) as (...args: unknown[]) => Promise<unknown>;
(pool as unknown as { query: (...args: unknown[]) => Promise<unknown> }).query = async (...args: unknown[]) => {
  if (chaos.dbLatencyMs > 0) await new Promise((r) => setTimeout(r, chaos.dbLatencyMs));
  return originalQuery(...args);
};

export const db = drizzle(pool, { schema, casing: undefined });
export type DB = typeof db;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type DbOrTx = DB | Tx;

export async function pingDb(timeoutMs = 2000): Promise<boolean> {
  const t = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs));
  const q = pool.query("SELECT 1").then(() => true).catch(() => false);
  return Promise.race([q, t]);
}
