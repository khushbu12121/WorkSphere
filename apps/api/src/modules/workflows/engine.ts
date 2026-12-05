import { and, count, eq, sql } from "drizzle-orm";
import type { Tx } from "../../db/client";
import { milestones, projects, tasks, workflowRules } from "../../db/schema";
import type { Task, WorkflowTriggerT } from "../../db/schema";
import { recordActivity } from "../../lib/audit";
import { stageJob } from "../../jobs/queue";
import { logger } from "../../lib/logger";

export interface WorkflowContext {
  orgId: string;
  trigger: WorkflowTriggerT;
  actorId: string | null;
  task?: Task;
  previousStatus?: string;
  milestone?: typeof milestones.$inferSelect;
}

export async function recalcProjectProgress(tx: Tx, orgId: string, projectId: string) {
  const [r] = await tx.select({ total: count(), done: sql<number>`count(*) filter (where ${tasks.status} = 'DONE')`.mapWith(Number) })
    .from(tasks).where(and(eq(tasks.orgId, orgId), eq(tasks.projectId, projectId)));
  const progress = r.total ? Math.round((r.done / r.total) * 100) : 0;
  await tx.update(projects).set({ progress }).where(and(eq(projects.id, projectId), eq(projects.orgId, orgId)));
  return progress;
}

/**
 * Rule-based workflow engine. Runs inside the caller's DB transaction; side effects that leave the
 * database (notifications/emails) are staged in the job outbox with deterministic idempotency keys,
 * so a retried request or a retried job can never notify twice. Returns staged job keys to dispatch
 * after commit.
 */
export async function runWorkflows(tx: Tx, ctx: WorkflowContext): Promise<string[]> {
  const rules = await tx.select().from(workflowRules)
    .where(and(eq(workflowRules.orgId, ctx.orgId), eq(workflowRules.trigger, ctx.trigger), eq(workflowRules.enabled, true)));
  const keys: string[] = [];
  const t = ctx.task;

  for (const rule of rules) {
    switch (rule.action) {
      case "NOTIFY_ASSIGNEE": {
        if (!t?.assigneeId || t.assigneeId === ctx.actorId) break;
        const isCreate = ctx.trigger === "TASK_CREATED";
        keys.push(await stageJob(tx, {
          queue: "notifications", name: "notify", orgId: ctx.orgId,
          key: `wf:${ctx.trigger}:task:${t.id}:v${t.version}:user:${t.assigneeId}`,
          payload: {
            orgId: ctx.orgId, userId: t.assigneeId, type: isCreate ? "TASK_ASSIGNED" : "TASK_STATUS_CHANGED",
            title: isCreate ? `New task assigned: ${t.title}` : `“${t.title}” moved to ${t.status.replace("_", " ")}`,
            body: isCreate ? "You have been assigned a new task." : `Status changed from ${ctx.previousStatus ?? "?"} to ${t.status}.`,
            link: `/tasks/${t.id}`, email: isCreate,
          },
        }));
        break;
      }
      case "CREATE_REMINDER": {
        if (!t?.assigneeId) break;
        const day = new Date().toISOString().slice(0, 10);
        keys.push(await stageJob(tx, {
          queue: "notifications", name: "notify", orgId: ctx.orgId,
          key: `wf:reminder:task:${t.id}:${day}`,
          payload: { orgId: ctx.orgId, userId: t.assigneeId, type: "TASK_OVERDUE", title: `Overdue: ${t.title}`, body: `This task was due ${t.dueDate?.toISOString().slice(0, 10)}.`, link: `/tasks/${t.id}`, email: true },
        }));
        break;
      }
      case "UPDATE_PROJECT_PROGRESS": {
        if (t) await recalcProjectProgress(tx, ctx.orgId, t.projectId);
        break;
      }
      case "RECORD_ACTIVITY": {
        if (t) await recordActivity({ orgId: ctx.orgId, projectId: t.projectId, taskId: t.id, actorId: ctx.actorId, type: "workflow.status_changed", payload: { from: ctx.previousStatus, to: t.status, rule: rule.name } }, tx);
        break;
      }
      case "NOTIFY_PROJECT_MANAGER": {
        const projectId = ctx.milestone?.projectId ?? t?.projectId;
        if (!projectId) break;
        const [p] = await tx.select({ managerId: projects.managerId, name: projects.name }).from(projects).where(and(eq(projects.id, projectId), eq(projects.orgId, ctx.orgId)));
        if (!p?.managerId || p.managerId === ctx.actorId) break;
        const subject = ctx.milestone ? `Milestone completed: ${ctx.milestone.name}` : `Task update: ${t?.title}`;
        keys.push(await stageJob(tx, {
          queue: "notifications", name: "notify", orgId: ctx.orgId,
          key: `wf:${ctx.trigger}:${ctx.milestone ? `ms:${ctx.milestone.id}` : `task:${t?.id}:v${t?.version}`}:pm:${p.managerId}`,
          payload: { orgId: ctx.orgId, userId: p.managerId, type: ctx.trigger, title: subject, body: `Project ${p.name}`, link: `/projects/${projectId}`, email: true },
        }));
        break;
      }
    }
    await tx.update(workflowRules).set({ runCount: sql`${workflowRules.runCount} + 1`, lastRunAt: new Date() }).where(eq(workflowRules.id, rule.id));
  }
  if (rules.length) logger.debug({ trigger: ctx.trigger, rules: rules.length, staged: keys.length }, "workflows executed");
  return keys;
}
