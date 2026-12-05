import fs from "node:fs/promises";
import path from "node:path";
import nodemailer, { type Transporter } from "nodemailer";
import { env } from "../config/env";
import { chaos } from "../lib/chaos";
import { logger } from "../lib/logger";

/**
 * Email adapter.
 *  - EMAIL_MODE=log  (default, works locally): writes each message to ./storage/outbox/*.json and logs it.
 *  - EMAIL_MODE=smtp (optional, needs SMTP_URL credentials): sends via nodemailer SMTP.
 * Failures throw so the background job retries with backoff; exhausted jobs are dead-lettered.
 */
let transport: Transporter | null = null;
export const sentLog: Array<{ to: string; subject: string }> = [];

export async function sendEmail(msg: { to: string; subject: string; text: string }) {
  if (chaos.emailFailure) throw new Error("Simulated email provider outage (503)");
  if (env.EMAIL_MODE === "smtp") {
    if (!env.SMTP_URL) throw new Error("SMTP_URL not configured");
    transport ??= nodemailer.createTransport(env.SMTP_URL, { connectionTimeout: 5000, socketTimeout: 10000 } as object);
    await transport.sendMail({ from: env.EMAIL_FROM, ...msg });
  } else {
    if (env.NODE_ENV !== "test") {
      const dir = path.resolve(env.STORAGE_LOCAL_DIR, "outbox");
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`), JSON.stringify({ from: env.EMAIL_FROM, ...msg, at: new Date().toISOString() }, null, 2));
    }
    logger.info({ to: msg.to, subject: msg.subject }, "email (log mode) delivered to local outbox");
  }
  sentLog.push({ to: msg.to, subject: msg.subject });
}
