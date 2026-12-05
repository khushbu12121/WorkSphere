import type { Request } from "express";
import type { DbOrTx } from "../db/client";
import { db } from "../db/client";
import { activityEvents, auditLogs } from "../db/schema";

export interface AuditEntry {
  orgId?: string | null;
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
}

/** Append-only audit trail. Never stores secrets (callers pass whitelisted metadata only). */
export async function audit(entry: AuditEntry, req?: Request, tx: DbOrTx = db) {
  await tx.insert(auditLogs).values({
    orgId: entry.orgId ?? null,
    actorId: entry.actorId ?? null,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    metadata: entry.metadata ?? {},
    ip: req?.ip ?? null,
    requestId: req?.id ?? null,
  });
}

/**
 * Identity events (login, logout, failed login) are not tied to one tenant. They are recorded once per
 * organization the user belongs to, so every tenant's auditors see their own members' sign-ins — and only those.
 */
export async function auditForUserOrgs(userId: string, entry: Omit<AuditEntry, "orgId">, req?: Request) {
  const { memberships } = await import("../db/schema");
  const { eq } = await import("drizzle-orm");
  const rows = await db.select({ orgId: memberships.orgId }).from(memberships).where(eq(memberships.userId, userId));
  if (!rows.length) return audit({ ...entry, orgId: null }, req);
  for (const r of rows) await audit({ ...entry, orgId: r.orgId }, req);
}

export interface ActivityEntry {
  orgId: string;
  projectId?: string | null;
  taskId?: string | null;
  actorId?: string | null;
  type: string;
  payload?: Record<string, unknown>;
}

export async function recordActivity(e: ActivityEntry | ActivityEntry[], tx: DbOrTx = db) {
  const rows = (Array.isArray(e) ? e : [e]).map((x) => ({ ...x, payload: x.payload ?? {} }));
  if (rows.length) await tx.insert(activityEvents).values(rows);
}
