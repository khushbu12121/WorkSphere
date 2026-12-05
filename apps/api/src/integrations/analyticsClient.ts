import { env } from "../config/env";
import { hmac } from "../lib/crypto";
import { unavailable } from "../lib/errors";
import { logger } from "../lib/logger";
import { inc } from "../lib/metrics";

/**
 * Authenticated service-to-service client for the FastAPI analytics service.
 * Each request is signed: X-Signature = HMAC-SHA256(secret, `${timestamp}.${body}`).
 * Timeout + one retry on network errors/5xx; never retries 4xx.
 */
export async function callAnalytics<T>(pathname: string, body: unknown, requestId?: string): Promise<T> {
  const payload = JSON.stringify(body);
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const ts = Math.floor(Date.now() / 1000).toString();
    try {
      const res = await fetch(`${env.ANALYTICS_URL}${pathname}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Service-Id": "worksphere-api",
          "X-Timestamp": ts,
          "X-Signature": hmac(env.SERVICE_SHARED_SECRET, `${ts}.${payload}`),
          ...(requestId ? { "X-Request-Id": requestId } : {}),
        },
        body: payload,
        signal: AbortSignal.timeout(env.ANALYTICS_TIMEOUT_MS),
      });
      if (res.status >= 500) throw new Error(`analytics ${res.status}`);
      if (!res.ok) {
        const text = await res.text();
        throw Object.assign(new Error(`analytics rejected request: ${res.status} ${text.slice(0, 200)}`), { noRetry: true });
      }
      inc("analytics_calls_total", { outcome: "ok" });
      return (await res.json()) as T;
    } catch (e) {
      lastErr = e;
      if ((e as { noRetry?: boolean }).noRetry) break;
    }
  }
  inc("analytics_calls_total", { outcome: "error" });
  logger.warn({ err: (lastErr as Error)?.message, pathname }, "analytics service call failed");
  throw unavailable("ANALYTICS_UNAVAILABLE", "Analytics service is unavailable. Core features are unaffected; please retry later.");
}
