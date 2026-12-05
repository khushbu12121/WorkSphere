import { Router } from "express";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db/client";
import { notifications } from "../../db/schema";
import { notFound } from "../../lib/errors";
import { asyncHandler, pageMeta, paginationSchema } from "../../lib/http";
import { orgOf } from "../../middleware/auth";
import { validate } from "../../middleware/common";

/** Notifications are scoped by BOTH org and recipient — users only ever see their own. */
export const notificationsRouter = Router();

notificationsRouter.get("/", validate({ query: paginationSchema.extend({ unread: z.enum(["true", "false"]).optional() }) }), asyncHandler(async (req, res) => {
  const q = req.query as unknown as { page: number; pageSize: number; unread?: string };
  const cond = and(eq(notifications.orgId, orgOf(req)), eq(notifications.userId, req.user!.id), q.unread === "true" ? isNull(notifications.readAt) : undefined);
  const [{ total }] = await db.select({ total: count() }).from(notifications).where(cond);
  const rows = await db.select().from(notifications).where(cond).orderBy(desc(notifications.createdAt)).limit(q.pageSize).offset((q.page - 1) * q.pageSize);
  res.json({ data: rows.map(({ idempotencyKey: _k, ...n }) => n), meta: pageMeta(q, total) });
}));

notificationsRouter.get("/unread-count", asyncHandler(async (req, res) => {
  const [{ n }] = await db.select({ n: count() }).from(notifications)
    .where(and(eq(notifications.orgId, orgOf(req)), eq(notifications.userId, req.user!.id), isNull(notifications.readAt)));
  res.json({ data: { count: n } });
}));

notificationsRouter.post("/read-all", asyncHandler(async (req, res) => {
  const r = await db.update(notifications).set({ readAt: new Date() })
    .where(and(eq(notifications.orgId, orgOf(req)), eq(notifications.userId, req.user!.id), isNull(notifications.readAt))).returning({ id: notifications.id });
  res.json({ data: { updated: r.length } });
}));

notificationsRouter.post("/:id/read", validate({ params: z.object({ id: z.string().uuid() }) }), asyncHandler(async (req, res) => {
  const [n] = await db.update(notifications).set({ readAt: new Date() })
    .where(and(eq(notifications.id, req.params.id), eq(notifications.orgId, orgOf(req)), eq(notifications.userId, req.user!.id))).returning();
  if (!n) throw notFound("Notification");
  res.json({ data: { id: n.id, readAt: n.readAt } });
}));
