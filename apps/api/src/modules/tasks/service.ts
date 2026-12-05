import crypto from "node:crypto";
import path from "node:path";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { attachments, comments, milestones, subtasks, tasks } from "../../db/schema";
import type { OrgRole, Task } from "../../db/schema";
import { recordActivity } from "../../lib/audit";
import { AppError, badRequest, forbidden, notFound } from "../../lib/errors";
import { inc } from "../../lib/metrics";
import { toOrg } from "../../lib/realtime";
import { storage } from "../../integrations/storage";
import { dispatch, stageJob } from "../../jobs/queue";
import { recalcProjectProgress, runWorkflows } from "../workflows/engine";
import { projectRepo } from "../projects/repository";
import { taskRepo, type TaskFilters } from "./repository";

export interface Actor { id: string; role: OrgRole }

export async function getTaskOr404(orgId: string, id: string) {
  const t = await taskRepo.findById(orgId, id);
  if (!t) throw notFound("Task");
  return t;
}

/** Members may only work on tasks in projects they belong to; owners/PMs anywhere in the org. */
async function assertProjectAccess(orgId: string, projectId: string, actor: Actor) {
  const p = await projectRepo.findById(orgId, projectId);
  if (!p) throw notFound("Project");
  if (actor.role === "MEMBER" && !(await projectRepo.isMember(orgId, projectId, actor.id))) throw forbidden("You are not a member of this project");
  return p;
}

async function assertAssignable(orgId: string, projectId: string, userId: string | null | undefined) {
  if (!userId) return;
  if (!(await projectRepo.isMember(orgId, projectId, userId))) throw badRequest("Assignee must be a member of the project");
}

async function assertMilestone(orgId: string, projectId: string, milestoneId: string | null | undefined) {
  if (!milestoneId) return;
  const [m] = await db.select({ id: milestones.id }).from(milestones).where(and(eq(milestones.id, milestoneId), eq(milestones.orgId, orgId), eq(milestones.projectId, projectId)));
  if (!m) throw badRequest("Milestone does not belong to this project");
}

export const listTasks = (orgId: string, userId: string, f: TaskFilters) => taskRepo.list(orgId, userId, f);

export async function getTask(orgId: string, id: string) {
  const t = await taskRepo.detail(orgId, id);
  if (!t) throw notFound("Task");
  return t;
}

export async function createTask(orgId: string, actor: Actor, input: {
  projectId: string; title: string; description?: string; status: Task["status"]; priority: Task["priority"];
  assigneeId?: string | null; milestoneId?: string | null; dueDate?: Date | null; labels: string[]; category?: string | null;
}) {
  await assertProjectAccess(orgId, input.projectId, actor);
  await assertAssignable(orgId, input.projectId, input.assigneeId);
  await assertMilestone(orgId, input.projectId, input.milestoneId);
  const { task, keys } = await db.transaction(async (tx) => {
    const number = await taskRepo.nextNumber(tx, orgId, input.projectId);
    if (!number) throw notFound("Project");
    const now = new Date();
    const [task] = await tx.insert(tasks).values({
      ...input, orgId, number, reporterId: actor.id, labels: [...new Set(input.labels)],
      startedAt: input.status !== "TODO" ? now : null, completedAt: input.status === "DONE" ? now : null, position: Date.now(),
    }).returning();
    await recordActivity({ orgId, projectId: task.projectId, taskId: task.id, actorId: actor.id, type: "task.created", payload: { title: task.title, status: task.status, assigneeId: task.assigneeId } }, tx);
    const keys = await runWorkflows(tx, { orgId, trigger: "TASK_CREATED", actorId: actor.id, task });
    await recalcProjectProgress(tx, orgId, task.projectId);
    return { task, keys };
  });
  await dispatch(keys);
  await toOrg(orgId, "task:created", { id: task.id, projectId: task.projectId, actorId: actor.id });
  return task;
}

const TRACKED: Array<keyof Task> = ["title", "description", "status", "priority", "assigneeId", "milestoneId", "dueDate", "labels", "category", "position"];
const norm = (v: unknown) => (v instanceof Date ? v.toISOString() : Array.isArray(v) ? JSON.stringify(v) : v ?? null);

/**
 * Optimistic concurrency control.
 * The UPDATE only matches when `version` equals the version the client read. If another user
 * saved first, zero rows match and we return 409 STALE_UPDATE with the latest task — nothing is
 * silently overwritten. Field changes, workflow side effects and outbox jobs commit atomically.
 */
export async function updateTask(orgId: string, actor: Actor, id: string, input: Partial<Task> & { version: number }) {
  const current = await getTaskOr404(orgId, id);
  await assertProjectAccess(orgId, current.projectId, actor);
  if (input.assigneeId !== undefined) await assertAssignable(orgId, current.projectId, input.assigneeId);
  if (input.milestoneId !== undefined) await assertMilestone(orgId, current.projectId, input.milestoneId);

  const { version, ...rest } = input;
  const fields = rest as Partial<Task>;
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of TRACKED) {
    if (k in fields && norm(fields[k]) !== norm(current[k])) changes[k] = { from: norm(current[k]), to: norm(fields[k]) };
  }

  const result = await db.transaction(async (tx) => {
    const patch: Partial<typeof tasks.$inferInsert> = { ...fields } as never;
    if (changes.status) {
      if (fields.status !== "TODO" && !current.startedAt) patch.startedAt = new Date();
      patch.completedAt = fields.status === "DONE" ? new Date() : null;
    }
    const [updated] = await tx.update(tasks)
      .set({ ...patch, version: sql`${tasks.version} + 1` })
      .where(and(eq(tasks.id, id), eq(tasks.orgId, orgId), eq(tasks.version, version)))
      .returning();
    if (!updated) return null;

    const keys: string[] = [];
    if (Object.keys(changes).length) {
      await recordActivity({ orgId, projectId: updated.projectId, taskId: id, actorId: actor.id, type: "task.updated", payload: { changes, version: updated.version } }, tx);
    }
    if (changes.status) {
      keys.push(...await runWorkflows(tx, { orgId, trigger: "TASK_STATUS_CHANGED", actorId: actor.id, task: updated, previousStatus: current.status }));
      if (updated.status === "DONE") keys.push(...await runWorkflows(tx, { orgId, trigger: "TASK_COMPLETED", actorId: actor.id, task: updated, previousStatus: current.status }));
      else if (current.status === "DONE") await recalcProjectProgress(tx, orgId, updated.projectId);
    }
    if (changes.assigneeId && updated.assigneeId && updated.assigneeId !== actor.id) {
      keys.push(await stageJob(tx, {
        queue: "notifications", name: "notify", orgId, key: `assign:task:${id}:v${updated.version}:user:${updated.assigneeId}`,
        payload: { orgId, userId: updated.assigneeId, type: "TASK_ASSIGNED", title: `You were assigned: ${updated.title}`, link: `/tasks/${id}`, email: true },
      }));
    }
    return { updated, keys };
  });

  if (!result) {
    const latest = await taskRepo.findById(orgId, id);
    if (!latest) throw notFound("Task");
    inc("task_stale_updates_total");
    throw new AppError(409, "STALE_UPDATE", "This task was changed by someone else after you loaded it. Review the latest version and re-apply your change.", {
      yourVersion: version, currentVersion: latest.version, current: latest,
    });
  }
  await dispatch(result.keys);
  await toOrg(orgId, "task:updated", { id, projectId: result.updated.projectId, version: result.updated.version, actorId: actor.id, fields: Object.keys(changes) });
  return { task: result.updated, changes };
}

export async function deleteTask(orgId: string, actor: Actor, id: string) {
  const t = await getTaskOr404(orgId, id);
  await assertProjectAccess(orgId, t.projectId, actor);
  await db.transaction(async (tx) => {
    await tx.delete(tasks).where(and(eq(tasks.id, id), eq(tasks.orgId, orgId)));
    await recordActivity({ orgId, projectId: t.projectId, taskId: id, actorId: actor.id, type: "task.deleted", payload: { title: t.title, number: t.number } }, tx);
    await recalcProjectProgress(tx, orgId, t.projectId);
  });
  await toOrg(orgId, "task:deleted", { id, projectId: t.projectId });
  return t;
}

// ── Subtasks ───────────────────────────────────────────────
export async function addSubtask(orgId: string, actor: Actor, taskId: string, title: string) {
  const t = await getTaskOr404(orgId, taskId);
  await assertProjectAccess(orgId, t.projectId, actor);
  return db.transaction(async (tx) => {
    const [s] = await tx.insert(subtasks).values({ orgId, taskId, title }).returning();
    await recordActivity({ orgId, projectId: t.projectId, taskId, actorId: actor.id, type: "subtask.created", payload: { title } }, tx);
    return s;
  });
}

export async function updateSubtask(orgId: string, actor: Actor, id: string, data: { title?: string; done?: boolean }) {
  const [s] = await db.select().from(subtasks).where(and(eq(subtasks.id, id), eq(subtasks.orgId, orgId)));
  if (!s) throw notFound("Subtask");
  const t = await getTaskOr404(orgId, s.taskId);
  await assertProjectAccess(orgId, t.projectId, actor);
  return db.transaction(async (tx) => {
    const [u] = await tx.update(subtasks).set(data).where(and(eq(subtasks.id, id), eq(subtasks.orgId, orgId))).returning();
    if (data.done !== undefined && data.done !== s.done)
      await recordActivity({ orgId, projectId: t.projectId, taskId: t.id, actorId: actor.id, type: data.done ? "subtask.completed" : "subtask.reopened", payload: { title: u.title } }, tx);
    return u;
  });
}

export async function deleteSubtask(orgId: string, actor: Actor, id: string) {
  const [s] = await db.select().from(subtasks).where(and(eq(subtasks.id, id), eq(subtasks.orgId, orgId)));
  if (!s) throw notFound("Subtask");
  const t = await getTaskOr404(orgId, s.taskId);
  await assertProjectAccess(orgId, t.projectId, actor);
  await db.delete(subtasks).where(and(eq(subtasks.id, id), eq(subtasks.orgId, orgId)));
}

// ── Comments ───────────────────────────────────────────────
export async function addComment(orgId: string, actor: Actor, taskId: string, body: string) {
  const t = await getTaskOr404(orgId, taskId);
  const { c, keys } = await db.transaction(async (tx) => {
    const [c] = await tx.insert(comments).values({ orgId, taskId, authorId: actor.id, body }).returning();
    await recordActivity({ orgId, projectId: t.projectId, taskId, actorId: actor.id, type: "task.commented", payload: { commentId: c.id, excerpt: body.slice(0, 80) } }, tx);
    const keys: string[] = [];
    if (t.assigneeId && t.assigneeId !== actor.id) {
      keys.push(await stageJob(tx, { queue: "notifications", name: "notify", orgId, key: `comment:${c.id}:user:${t.assigneeId}`,
        payload: { orgId, userId: t.assigneeId, type: "TASK_COMMENT", title: `New comment on ${t.title}`, body: body.slice(0, 140), link: `/tasks/${taskId}` } }));
    }
    return { c, keys };
  });
  await dispatch(keys);
  await toOrg(orgId, "task:commented", { id: taskId, commentId: c.id });
  return c;
}

// ── Attachments ────────────────────────────────────────────
export const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf", "text/plain", "text/csv", "application/zip",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]);

export async function addAttachment(orgId: string, actor: Actor, taskId: string, file: { originalname: string; mimetype: string; size: number; buffer: Buffer }) {
  const t = await getTaskOr404(orgId, taskId);
  await assertProjectAccess(orgId, t.projectId, actor);
  if (!ALLOWED_MIME.has(file.mimetype)) throw badRequest(`File type ${file.mimetype} is not allowed`);
  const safeName = path.basename(file.originalname).replace(/[^\w.\- ]/g, "_").slice(0, 120) || "file";
  const key = `${orgId}/${taskId}/${crypto.randomUUID()}-${safeName}`;
  await storage.put(key, file.buffer, file.mimetype);
  return db.transaction(async (tx) => {
    const [a] = await tx.insert(attachments).values({ orgId, taskId, fileName: safeName, mimeType: file.mimetype, size: file.size, storageKey: key, uploadedById: actor.id }).returning();
    await recordActivity({ orgId, projectId: t.projectId, taskId, actorId: actor.id, type: "attachment.added", payload: { fileName: safeName, size: file.size } }, tx);
    return a;
  });
}

export async function getAttachment(orgId: string, id: string) {
  const [a] = await db.select().from(attachments).where(and(eq(attachments.id, id), eq(attachments.orgId, orgId)));
  if (!a) throw notFound("Attachment");
  return a;
}

export async function deleteAttachment(orgId: string, actor: Actor, id: string) {
  const a = await getAttachment(orgId, id);
  const t = await getTaskOr404(orgId, a.taskId);
  await assertProjectAccess(orgId, t.projectId, actor);
  await db.transaction(async (tx) => {
    await tx.delete(attachments).where(and(eq(attachments.id, id), eq(attachments.orgId, orgId)));
    await recordActivity({ orgId, projectId: t.projectId, taskId: t.id, actorId: actor.id, type: "attachment.removed", payload: { fileName: a.fileName } }, tx);
  });
  await storage.remove(a.storageKey).catch(() => undefined);
}
