import { Router } from "express";
import { count, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { env } from "../../config/env";
import { db } from "../../db/client";
import { jobRecords, memberships, organizations, projects, tasks, users } from "../../db/schema";
import { audit } from "../../lib/audit";
import { chaos, publishChaos, resetChaos } from "../../lib/chaos";
import { forbidden, notFound } from "../../lib/errors";
import { asyncHandler, pageMeta, paginationSchema } from "../../lib/http";
import { validate } from "../../middleware/common";
import { requeue, sweepPending } from "../../jobs/queue";

/** Platform-administrator console (cross-tenant, aggregated metadata only — no task/project contents). */
export const adminRouter = Router();

adminRouter.get("/organizations", asyncHandler(async (_req, res) => {
  const rows = await db.select({
    id: organizations.id, name: organizations.name, slug: organizations.slug, plan: organizations.plan, createdAt: organizations.createdAt,
    members: sql<number>`(select count(*) from ${memberships} m where m.org_id = ${organizations.id})`.mapWith(Number),
    projects: sql<number>`(select count(*) from ${projects} p where p.org_id = ${organizations.id})`.mapWith(Number),
    tasks: sql<number>`(select count(*) from ${tasks} t where t.org_id = ${organizations.id})`.mapWith(Number),
  }).from(organizations).orderBy(organizations.name);
  res.json({ data: rows });
}));

adminRouter.get("/stats", asyncHandler(async (_req, res) => {
  const [[o], [u], [t], jobs] = await Promise.all([
    db.select({ n: count() }).from(organizations), db.select({ n: count() }).from(users), db.select({ n: count() }).from(tasks),
    db.select({ status: jobRecords.status, n: count() }).from(jobRecords).groupBy(jobRecords.status),
  ]);
  res.json({ data: { organizations: o.n, users: u.n, tasks: t.n, jobs: Object.fromEntries(jobs.map((j) => [j.status, j.n])) } });
}));

adminRouter.get("/jobs", validate({ query: paginationSchema.extend({ status: z.enum(["PENDING", "COMPLETED", "FAILED", "DEAD"]).optional() }) }), asyncHandler(async (req, res) => {
  const q = req.query as unknown as { page: number; pageSize: number; status?: "PENDING" | "COMPLETED" | "FAILED" | "DEAD" };
  const cond = q.status ? eq(jobRecords.status, q.status) : undefined;
  const [{ total }] = await db.select({ total: count() }).from(jobRecords).where(cond);
  const rows = await db.select({ id: jobRecords.id, queue: jobRecords.queue, name: jobRecords.name, idempotencyKey: jobRecords.idempotencyKey, status: jobRecords.status,
    attempts: jobRecords.attempts, lastError: jobRecords.lastError, createdAt: jobRecords.createdAt, completedAt: jobRecords.completedAt })
    .from(jobRecords).where(cond).orderBy(desc(jobRecords.createdAt)).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
  res.json({ data: rows, meta: pageMeta(q, total) });
}));

/** Controlled recovery path for dead-lettered jobs. Idempotency keys make the retry safe. */
adminRouter.post("/jobs/:id/retry", validate({ params: z.object({ id: z.string().uuid() }) }), asyncHandler(async (req, res) => {
  const [j] = await db.update(jobRecords).set({ status: "PENDING", attempts: 0, lastError: null }).where(eq(jobRecords.id, req.params.id)).returning();
  if (!j) throw notFound("Job");
  await requeue(j.idempotencyKey);
  await audit({ orgId: j.orgId, actorId: req.user!.id, action: "job.retried", entityType: "job", entityId: j.id, metadata: { key: j.idempotencyKey } }, req);
  const [after] = await db.select().from(jobRecords).where(eq(jobRecords.id, j.id));
  res.json({ data: { id: after.id, status: after.status, attempts: after.attempts } });
}));

adminRouter.post("/jobs/sweep", asyncHandler(async (_req, res) => {
  res.json({ data: { redispatched: await sweepPending(0) } });
}));

/** Fault injection for incident drills — disabled unless CHAOS_ENABLED=true. */
adminRouter.get("/chaos", (_req, res) => { res.json({ data: { enabled: env.CHAOS_ENABLED, ...chaos } }); });
adminRouter.post("/chaos", validate({ body: z.object({ dbLatencyMs: z.number().int().min(0).max(30000).optional(), emailFailure: z.boolean().optional(), redisDown: z.boolean().optional(), reset: z.boolean().optional() }) }),
  asyncHandler(async (req, res) => {
    if (!env.CHAOS_ENABLED) throw forbidden("Chaos drills are disabled (set CHAOS_ENABLED=true in a non-production environment)");
    if (req.body.reset) resetChaos();
    else Object.assign(chaos, Object.fromEntries(Object.entries(req.body).filter(([k]) => k !== "reset")));
    await publishChaos();
    await audit({ actorId: req.user!.id, action: "chaos.updated", entityType: "system", metadata: { ...chaos } }, req);
    res.json({ data: { enabled: true, ...chaos } });
  }));
