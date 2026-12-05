import { Router, raw } from "express";
import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { env } from "../../config/env";
import { db } from "../../db/client";
import { organizations, webhookEvents } from "../../db/schema";
import { audit } from "../../lib/audit";
import { AppError, badRequest } from "../../lib/errors";
import { asyncHandler } from "../../lib/http";
import { inc } from "../../lib/metrics";
import { orgOf, requireOrg, requirePermission, authenticate } from "../../middleware/auth";
import { validate } from "../../middleware/common";
import { signWebhook, verifyWebhook } from "../../integrations/webhookSignature";

const PROVIDERS = new Set(["billing-sandbox", "generic"]);
const eventSchema = z.object({ id: z.string().min(3).max(120), type: z.string().min(3).max(80), data: z.record(z.string(), z.unknown()).default({}) });
const PLANS = ["FREE", "PRO", "ENTERPRISE"] as const;

/**
 * Verify signature → persist (unique provider+eventId) → process once.
 * A duplicate delivery hits the unique constraint and returns 200 {duplicate:true} without side effects.
 */
export async function receiveWebhook(provider: string, rawBody: string, signature: string | undefined) {
  if (!PROVIDERS.has(provider)) throw new AppError(404, "UNKNOWN_PROVIDER", "Unknown webhook provider");
  if (!verifyWebhook(env.WEBHOOK_SECRET, rawBody, signature)) {
    inc("webhooks_rejected_total", { reason: "signature" });
    throw new AppError(401, "INVALID_SIGNATURE", "Webhook signature verification failed");
  }
  let evt: z.infer<typeof eventSchema>;
  try { evt = eventSchema.parse(JSON.parse(rawBody)); } catch { throw badRequest("Invalid webhook payload"); }

  const orgId = typeof evt.data.orgId === "string" ? evt.data.orgId : null;
  const [row] = await db.insert(webhookEvents).values({ provider, eventId: evt.id, type: evt.type, payload: evt, orgId })
    .onConflictDoNothing({ target: [webhookEvents.provider, webhookEvents.eventId] }).returning();
  if (!row) {
    inc("webhooks_duplicate_total");
    return { received: true, duplicate: true };
  }
  try {
    let status = "IGNORED";
    if (provider === "billing-sandbox" && evt.type === "subscription.updated") {
      const plan = z.enum(PLANS).parse(evt.data.plan);
      if (!orgId) throw new Error("orgId missing");
      const [o] = await db.update(organizations).set({ plan }).where(eq(organizations.id, orgId)).returning();
      if (!o) throw new Error("organization not found");
      await audit({ orgId, action: "subscription.updated", entityType: "organization", entityId: orgId, metadata: { plan, provider, eventId: evt.id } });
      status = "PROCESSED";
    }
    await db.update(webhookEvents).set({ status, processedAt: new Date() }).where(eq(webhookEvents.id, row.id));
    inc("webhooks_processed_total", { status });
    return { received: true, duplicate: false, status };
  } catch (e) {
    await db.update(webhookEvents).set({ status: "FAILED", error: (e as Error).message.slice(0, 300) }).where(eq(webhookEvents.id, row.id));
    throw badRequest(`Webhook could not be processed: ${(e as Error).message}`);
  }
}

export const webhooksRouter = Router();
webhooksRouter.post("/:provider", raw({ type: "*/*", limit: "256kb" }), asyncHandler(async (req, res) => {
  const body = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
  res.json({ data: await receiveWebhook(req.params.provider, body, req.header("x-worksphere-signature")) });
}));

/**
 * SANDBOX payment adapter — never processes real payments. Simulates a provider checkout by
 * producing a signed `subscription.updated` event and feeding it through the real webhook pipeline.
 */
export const billingRouter = Router();
billingRouter.post("/checkout", authenticate, requireOrg, requirePermission("org:update"), validate({ body: z.object({ plan: z.enum(PLANS) }) }), asyncHandler(async (req, res) => {
  const evt = { id: `evt_sandbox_${crypto.randomUUID()}`, type: "subscription.updated", data: { orgId: orgOf(req), plan: req.body.plan, mode: "sandbox" } };
  const raw = JSON.stringify(evt);
  const result = await receiveWebhook("billing-sandbox", raw, signWebhook(env.WEBHOOK_SECRET, raw));
  res.json({ data: { mode: "SANDBOX (simulated — no real payment)", eventId: evt.id, plan: req.body.plan, ...result } });
}));
