import { hmac, safeEqual } from "../lib/crypto";

/**
 * Header format (Stripe-style): `X-WorkSphere-Signature: t=<unix>,v1=<hex hmac>`
 * signed payload = `${t}.${rawBody}`; rejects signatures older than `toleranceSec` (replay protection).
 */
export function signWebhook(secret: string, rawBody: string, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${hmac(secret, `${t}.${rawBody}`)}`;
}

export function verifyWebhook(secret: string, rawBody: string, header: string | undefined, toleranceSec = 300): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((kv) => kv.trim().split("=") as [string, string]));
  const t = Number(parts.t);
  if (!parts.v1 || !Number.isFinite(t)) return false;
  if (Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
  return safeEqual(hmac(secret, `${t}.${rawBody}`), parts.v1);
}
