import { Router } from "express";
import { and, count, desc, eq, gte, lte, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { auditLogs, users } from "../../db/schema";
import { asyncHandler, pageMeta, paginationSchema } from "../../lib/http";
import { orgOf, requirePermission } from "../../middleware/auth";
import { validate } from "../../middleware/common";

/** Read-only audit trail for owners and auditors. There are intentionally no write/delete routes. */
export const auditRouter = Router();
auditRouter.use(requirePermission("audit:read"));

const q = paginationSchema.extend({
  action: z.string().max(60).optional(),
  entityType: z.string().max(40).optional(),
  actorId: z.string().uuid().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

function where(orgId: string, f: z.infer<typeof q>) {
  const c: SQL[] = [eq(auditLogs.orgId, orgId)];
  if (f.action) c.push(eq(auditLogs.action, f.action));
  if (f.entityType) c.push(eq(auditLogs.entityType, f.entityType));
  if (f.actorId) c.push(eq(auditLogs.actorId, f.actorId));
  if (f.from) c.push(gte(auditLogs.createdAt, f.from));
  if (f.to) c.push(lte(auditLogs.createdAt, f.to));
  return and(...c);
}

const cols = { id: auditLogs.id, action: auditLogs.action, entityType: auditLogs.entityType, entityId: auditLogs.entityId, metadata: auditLogs.metadata,
  ip: auditLogs.ip, requestId: auditLogs.requestId, createdAt: auditLogs.createdAt, actorId: auditLogs.actorId, actorName: users.name, actorEmail: users.email };

auditRouter.get("/", validate({ query: q }), asyncHandler(async (req, res) => {
  const f = req.query as unknown as z.infer<typeof q>;
  const cond = where(orgOf(req), f);
  const [{ total }] = await db.select({ total: count() }).from(auditLogs).where(cond);
  const rows = await db.select(cols).from(auditLogs).leftJoin(users, eq(users.id, auditLogs.actorId)).where(cond)
    .orderBy(desc(auditLogs.createdAt)).limit(f.pageSize).offset((f.page - 1) * f.pageSize);
  res.json({ data: rows, meta: pageMeta(f, total) });
}));

auditRouter.get("/actions", asyncHandler(async (req, res) => {
  const rows = await db.selectDistinct({ action: auditLogs.action }).from(auditLogs).where(eq(auditLogs.orgId, orgOf(req))).orderBy(auditLogs.action);
  res.json({ data: rows.map((r) => r.action) });
}));

auditRouter.get("/export.csv", validate({ query: q }), asyncHandler(async (req, res) => {
  const f = req.query as unknown as z.infer<typeof q>;
  const rows = await db.select(cols).from(auditLogs).leftJoin(users, eq(users.id, auditLogs.actorId)).where(where(orgOf(req), f)).orderBy(desc(auditLogs.createdAt)).limit(10000);
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = ["timestamp,actor,action,entity_type,entity_id,ip,request_id,metadata", ...rows.map((r) =>
    [r.createdAt.toISOString(), r.actorEmail ?? "system", r.action, r.entityType, r.entityId, r.ip, r.requestId, JSON.stringify(r.metadata)].map(esc).join(","))];
  res.type("text/csv").setHeader("Content-Disposition", 'attachment; filename="audit-log.csv"');
  res.send(lines.join("\n"));
}));
