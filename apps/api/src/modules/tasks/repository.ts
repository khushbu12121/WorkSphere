import { and, asc, count, desc, eq, ilike, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, type DbOrTx } from "../../db/client";
import { activityEvents, attachments, comments, milestones, projects, subtasks, tasks, users } from "../../db/schema";

const assignee = alias(users, "assignee");
const reporter = alias(users, "reporter");
const PRIORITY_RANK = sql`case ${tasks.priority} when 'URGENT' then 4 when 'HIGH' then 3 when 'MEDIUM' then 2 else 1 end`;

export interface TaskFilters {
  projectId?: string; status?: string; priority?: string; assigneeId?: string; label?: string; search?: string; overdue?: string;
  sort: string; page: number; pageSize: number;
}

const taskColumns = {
  id: tasks.id, projectId: tasks.projectId, projectKey: projects.key, projectName: projects.name, number: tasks.number,
  title: tasks.title, status: tasks.status, priority: tasks.priority, category: tasks.category, labels: tasks.labels,
  assigneeId: tasks.assigneeId, assigneeName: assignee.name, dueDate: tasks.dueDate, milestoneId: tasks.milestoneId,
  position: tasks.position, version: tasks.version, createdAt: tasks.createdAt, updatedAt: tasks.updatedAt, completedAt: tasks.completedAt,
  subtaskCount: sql<number>`(select count(*) from ${subtasks} s where s.task_id = ${tasks.id})`.mapWith(Number),
  subtaskDone: sql<number>`(select count(*) from ${subtasks} s where s.task_id = ${tasks.id} and s.done)`.mapWith(Number),
  commentCount: sql<number>`(select count(*) from ${comments} c where c.task_id = ${tasks.id})`.mapWith(Number),
};

/** Task data access — every statement carries the orgId predicate (tenant isolation). */
export const taskRepo = {
  async list(orgId: string, userId: string, f: TaskFilters) {
    const where: SQL[] = [eq(tasks.orgId, orgId)];
    if (f.projectId) where.push(eq(tasks.projectId, f.projectId));
    if (f.status) where.push(eq(tasks.status, f.status as never));
    if (f.priority) where.push(eq(tasks.priority, f.priority as never));
    if (f.assigneeId === "me") where.push(eq(tasks.assigneeId, userId));
    else if (f.assigneeId === "unassigned") where.push(sql`${tasks.assigneeId} is null`);
    else if (f.assigneeId) where.push(eq(tasks.assigneeId, f.assigneeId));
    if (f.label) where.push(sql`${f.label} = any(${tasks.labels})`);
    if (f.search) where.push(or(ilike(tasks.title, `%${f.search}%`), ilike(tasks.description, `%${f.search}%`))!);
    if (f.overdue === "true") where.push(and(lt(tasks.dueDate, new Date()), ne(tasks.status, "DONE"))!);
    const cond = and(...where);
    const desc_ = f.sort.startsWith("-");
    const key = f.sort.replace("-", "");
    const col = key === "priority" ? PRIORITY_RANK : key === "dueDate" ? tasks.dueDate : key === "createdAt" ? tasks.createdAt : key === "position" ? tasks.position : tasks.updatedAt;
    const order = desc_ ? sql`${col} desc nulls last` : sql`${col} asc nulls last`;
    const [{ total }] = await db.select({ total: count() }).from(tasks).where(cond);
    const rows = await db.select(taskColumns).from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId)).leftJoin(assignee, eq(assignee.id, tasks.assigneeId))
      .where(cond).orderBy(order, asc(tasks.number)).limit(f.pageSize).offset((f.page - 1) * f.pageSize);
    return { rows, total };
  },
  async findById(orgId: string, id: string, tx: DbOrTx = db) {
    const [t] = await tx.select().from(tasks).where(and(eq(tasks.id, id), eq(tasks.orgId, orgId)));
    return t ?? null;
  },
  async detail(orgId: string, id: string) {
    const [t] = await db.select({
      ...taskColumns, description: tasks.description, reporterId: tasks.reporterId, reporterName: reporter.name,
      startedAt: tasks.startedAt, milestoneName: milestones.name, projectManagerId: projects.managerId,
    }).from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId)).leftJoin(assignee, eq(assignee.id, tasks.assigneeId))
      .innerJoin(reporter, eq(reporter.id, tasks.reporterId)).leftJoin(milestones, eq(milestones.id, tasks.milestoneId))
      .where(and(eq(tasks.id, id), eq(tasks.orgId, orgId)));
    if (!t) return null;
    const [subs, atts] = await Promise.all([
      db.select().from(subtasks).where(and(eq(subtasks.orgId, orgId), eq(subtasks.taskId, id))).orderBy(asc(subtasks.createdAt)),
      db.select({ id: attachments.id, fileName: attachments.fileName, mimeType: attachments.mimeType, size: attachments.size, createdAt: attachments.createdAt, uploadedBy: users.name })
        .from(attachments).innerJoin(users, eq(users.id, attachments.uploadedById))
        .where(and(eq(attachments.orgId, orgId), eq(attachments.taskId, id))).orderBy(desc(attachments.createdAt)),
    ]);
    return { ...t, subtasks: subs, attachments: atts };
  },
  async comments(orgId: string, taskId: string) {
    return db.select({ id: comments.id, body: comments.body, createdAt: comments.createdAt, authorId: users.id, authorName: users.name })
      .from(comments).innerJoin(users, eq(users.id, comments.authorId))
      .where(and(eq(comments.orgId, orgId), eq(comments.taskId, taskId))).orderBy(asc(comments.createdAt));
  },
  async activity(orgId: string, taskId: string) {
    return db.select({ id: activityEvents.id, type: activityEvents.type, payload: activityEvents.payload, createdAt: activityEvents.createdAt, actorId: activityEvents.actorId, actorName: users.name })
      .from(activityEvents).leftJoin(users, eq(users.id, activityEvents.actorId))
      .where(and(eq(activityEvents.orgId, orgId), eq(activityEvents.taskId, taskId))).orderBy(desc(activityEvents.createdAt)).limit(200);
  },
  async nextNumber(tx: DbOrTx, orgId: string, projectId: string) {
    const [r] = await tx.update(projects).set({ taskCounter: sql`${projects.taskCounter} + 1` })
      .where(and(eq(projects.id, projectId), eq(projects.orgId, orgId))).returning({ n: projects.taskCounter });
    return r?.n ?? null;
  },
};
