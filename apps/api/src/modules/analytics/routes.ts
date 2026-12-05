import { Router } from "express";
import { eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { db } from "../../db/client";
import { projects, tasks, users } from "../../db/schema";
import { callAnalytics } from "../../integrations/analyticsClient";
import { asyncHandler } from "../../lib/http";
import { orgOf, requirePermission } from "../../middleware/auth";
import { validate } from "../../middleware/common";

/**
 * Express owns the data (system of record) and sends a minimal, tenant-scoped task snapshot to the
 * FastAPI analytics service, which owns the calculations (health score, cycle time, workload, delivery).
 */
const assignee = alias(users, "assignee");
async function snapshot(orgId: string) {
  const rows = await db.select({
    id: tasks.id, project_id: tasks.projectId, project_name: projects.name, project_due_date: projects.dueDate,
    assignee_id: tasks.assigneeId, assignee_name: assignee.name, status: tasks.status, priority: tasks.priority,
    created_at: tasks.createdAt, started_at: tasks.startedAt, completed_at: tasks.completedAt, due_date: tasks.dueDate,
  }).from(tasks).innerJoin(projects, eq(projects.id, tasks.projectId)).leftJoin(assignee, eq(assignee.id, tasks.assigneeId))
    .where(eq(tasks.orgId, orgId)).limit(20000);
  return rows;
}

export const analyticsRouter = Router();
analyticsRouter.use(requirePermission("analytics:read"));

analyticsRouter.get("/projects", asyncHandler(async (req, res) => {
  res.json({ data: await callAnalytics("/v1/analytics/project-health", { org_id: orgOf(req), tasks: await snapshot(orgOf(req)) }, req.id) });
}));
analyticsRouter.get("/workload", asyncHandler(async (req, res) => {
  res.json({ data: await callAnalytics("/v1/analytics/team-workload", { org_id: orgOf(req), tasks: await snapshot(orgOf(req)) }, req.id) });
}));
analyticsRouter.get("/productivity", validate({ query: z.object({ days: z.coerce.number().int().min(7).max(365).default(56) }) }), asyncHandler(async (req, res) => {
  const days = (req.query as unknown as { days: number }).days;
  res.json({ data: await callAnalytics("/v1/analytics/productivity", { org_id: orgOf(req), window_days: days, tasks: await snapshot(orgOf(req)) }, req.id) });
}));
