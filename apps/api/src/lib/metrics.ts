/** Minimal Prometheus-format metrics (no extra dependency). */
const counters = new Map<string, number>();
export function inc(name: string, labels: Record<string, string | number> = {}, by = 1) {
  const l = Object.entries(labels).map(([k, v]) => `${k}="${v}"`).join(",");
  const key = l ? `${name}{${l}}` : name;
  counters.set(key, (counters.get(key) ?? 0) + by);
}
export function renderMetrics() {
  const lines = [`process_uptime_seconds ${process.uptime().toFixed(0)}`, `process_resident_memory_bytes ${process.memoryUsage().rss}`];
  for (const [k, v] of counters) lines.push(`${k} ${v}`);
  return lines.join("\n") + "\n";
}
