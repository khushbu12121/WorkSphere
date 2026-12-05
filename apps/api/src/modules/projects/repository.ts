import { and, asc, count, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { db, type DbOrTx } from "../../db/client";
import { activityEvents, comments, milestones, projectMembers, projects, tasks, users } from "../../db/schema";

/** Data access for projects. Every query is constrained by orgId (tenant isolation). */
export const projectRepo = {
  async list(orgId: string, f: { status?: string; search?: string; page: number; pageSize: number }) {
    const where: SQL[] = [eq(projects.orgId, orgId)];
    if (f.status) where.push(eq(projects.status, f.status as never));
    if (f.search) where.push(or(ilike(projects.name, `%${f.search}%`), ilike(projects.key, `%${f.search}%`))!);
    const cond = and(...where);
    const [{ total }] = await db.select({ total: count() }).from(projects).where(cond);
    const rows = await db.select({
      id: projects.id, name: projects.name, key: projects.key, description: projects.description, status: projects.status,
      startDate: projects.startDate, dueDate: projects.dueDate, progress: projects.progress, managerId: projects.managerId,
      managerName: users.name, createdAt: projects.createdAt, updatedAt: projects.updatedAt,
      taskCount: sql<number>`(select count(*) from ${tasks} t where t.project_id = ${projects.id})`.mapWith(Number),
      openTaskCount: sql<number>`(select count(*) from ${tasks} t where t.project_id = ${projects.id} and t.status <> 'DONE')`.mapWith(Number),
      memberCount: sql<number>`(select count(*) from ${projectMembers} pm where pm.project_id = ${projects.id})`.mapWith(Number),
    }).from(projects).leftJoin(users, eq(users.id, projects.managerId)).where(cond)
      .orderBy(desc(projects.updatedAt)).limit(f.pageSize).offset((f.page - 1) * f.pageSize);
    return { rows, total };
  },
  async findById(orgId: string, id: string, tx: DbOrTx = db) {
    const [p] = await tx.select().from(projects).where(and(eq(projects.id, id), eq(projects.orgId, orgId)));
    return p ?? null;
  },
  async members(orgId: string, projectId: string) {
    return db.select({ userId: users.id, name: users.name, email: users.email, addedAt: projectMembers.addedAt })
      .from(projectMembers).innerJoin(users, eq(users.id, projectMembers.userId))
      .where(and(eq(projectMembers.orgId, orgId), eq(projectMembers.projectId, projectId))).orderBy(asc(users.name));
  },
  async isMember(orgId: string, projectId: string, userId: string) {
    const [r] = await db.select({ u: projectMembers.userId }).from(projectMembers)
      .where(and(eq(projectMembers.orgId, orgId), eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)));
    return !!r;
  },
  async statusCounts(orgId: string, projectId: string) {
    return db.select({ status: tasks.status, n: count() }).from(tasks)
      .where(and(eq(tasks.orgId, orgId), eq(tasks.projectId, projectId))).groupBy(tasks.status);
  },
  async milestones(orgId: string, projectId: string) {
    return db.select({
      id: milestones.id, name: milestones.name, dueDate: milestones.dueDate, status: milestones.status, completedAt: milestones.completedAt,
      taskCount: sql<number>`(select count(*) from ${tasks} t where t.milestone_id = ${milestones.id})`.mapWith(Number),
      doneCount: sql<number>`(select count(*) from ${tasks} t where t.milestone_id = ${milestones.id} and t.status = 'DONE')`.mapWith(Number),
    }).from(milestones).where(and(eq(milestones.orgId, orgId), eq(milestones.projectId, projectId))).orderBy(asc(milestones.dueDate));
  },
  async activity(orgId: string, projectId: string, page: number, pageSize: number) {
    const cond = and(eq(activityEvents.orgId, orgId), eq(activityEvents.projectId, projectId));
    const [{ total }] = await db.select({ total: count() }).from(activityEvents).where(cond);
    const rows = await db.select({ id: activityEvents.id, type: activityEvents.type, payload: activityEvents.payload, taskId: activityEvents.taskId, createdAt: activityEvents.createdAt, actorId: activityEvents.actorId, actorName: users.name })
      .from(activityEvents).leftJoin(users, eq(users.id, activityEvents.actorId)).where(cond)
      .orderBy(desc(activityEvents.createdAt)).limit(pageSize).offset((page - 1) * pageSize);
    return { rows, total };
  },
  async comments(orgId: string, projectId: string) {
    return db.select({ id: comments.id, body: comments.body, createdAt: comments.createdAt, authorId: users.id, authorName: users.name })
      .from(comments).innerJoin(users, eq(users.id, comments.authorId))
      .where(and(eq(comments.orgId, orgId), eq(comments.projectId, projectId))).orderBy(asc(comments.createdAt));
  },
  async calendarItems(orgId: string, projectId?: string) {
    const tc = [eq(tasks.orgId, orgId), sql`${tasks.dueDate} is not null`];
    if (projectId) tc.push(eq(tasks.projectId, projectId));
    const ts = await db.select({ id: tasks.id, title: tasks.title, dueDate: tasks.dueDate, status: tasks.status, key: projects.key, number: tasks.number })
      .from(tasks).innerJoin(projects, eq(projects.id, tasks.projectId)).where(and(...tc));
    const mc = [eq(milestones.orgId, orgId), sql`${milestones.dueDate} is not null`];
    if (projectId) mc.push(eq(milestones.projectId, projectId));
    const ms = await db.select({ id: milestones.id, name: milestones.name, dueDate: milestones.dueDate, status: milestones.status }).from(milestones).where(and(...mc));
    return { ts, ms };
  },
  async usersInOrg(orgId: string, ids: string[]) {
    if (!ids.length) return [];
    const { memberships } = await import("../../db/schema");
    const rows = await db.select({ userId: memberships.userId }).from(memberships).where(and(eq(memberships.orgId, orgId), inArray(memberships.userId, ids)));
    return rows.map((r) => r.userId);
  },
};
