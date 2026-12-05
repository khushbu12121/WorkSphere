/**
 * Runtime fault-injection switches used by the incident-response drills (Assessment 15).
 * Only mutable through /api/v1/admin/chaos when CHAOS_ENABLED=true (never in production).
 * The API publishes the state to Redis so the separate worker process sees the same switches.
 */
export const chaos = {
  dbLatencyMs: 0,
  emailFailure: false,
  redisDown: false,
};
export type ChaosState = typeof chaos;
const KEY = "worksphere:chaos";

export function resetChaos() {
  chaos.dbLatencyMs = 0;
  chaos.emailFailure = false;
  chaos.redisDown = false;
}

export async function publishChaos() {
  const { env } = await import("../config/env");
  if (!env.CHAOS_ENABLED || env.QUEUE_INLINE) return;
  const { redis } = await import("./redis");
  await redis().set(KEY, JSON.stringify(chaos), "EX", 3600).catch(() => undefined);
}

/** Worker side: poll the shared drill state (cheap GET every 2 s, only when drills are enabled). */
export function followChaos(intervalMs = 2000) {
  return setInterval(async () => {
    try {
      const { redis } = await import("./redis");
      const raw = await redis().get(KEY);
      if (raw) Object.assign(chaos, JSON.parse(raw));
      else resetChaos();
    } catch { /* drills are best-effort */ }
  }, intervalMs);
}
