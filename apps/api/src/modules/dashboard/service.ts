import { and, count, desc, eq, gte, isNotNull, lte, ne, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { activityEvents, projects, tasks, users } from "../../db/schema";

/** All dashboard figures are computed live from PostgreSQL for the active organization. */
export async function computeDashboard(orgId: string) {
  const now = new Date();
  const in14 = new Date(now.getTime() + 14 * 86400_000);
  const since30 = new Date(now.getTime() - 30 * 86400_000);
  const since8w = new Date(now.getTime() - 56 * 86400_000);

  const [projAgg] = await db.select({
    total: count(),
    active: sql<number>`count(*) filter (where ${projects.status} = 'ACTIVE')`.mapWith(Number),
    completed: sql<number>`count(*) filter (where ${projects.status} = 'COMPLETED')`.mapWith(Number),
  }).from(projects).where(eq(projects.orgId, orgId));

  const [taskAgg] = await db.select({
    total: count(),
    completed: sql<number>`count(*) filter (where ${tasks.status} = 'DONE')`.mapWith(Number),
    pending: sql<number>`count(*) filter (where ${tasks.status} <> 'DONE')`.mapWith(Number),
    overdue: sql<number>`count(*) filter (where ${tasks.status} <> 'DONE' and ${tasks.dueDate} < now())`.mapWith(Number),
    completedLast30: sql<number>`count(*) filter (where ${tasks.completedAt} >= ${since30})`.mapWith(Number),
  }).from(tasks).where(eq(tasks.orgId, orgId));

  const byStatus = await db.select({ status: tasks.status, count: count() }).from(tasks).where(eq(tasks.orgId, orgId)).groupBy(tasks.status);

  const projectProgress = await db.select({ id: projects.id, name: projects.name, key: projects.key, progress: projects.progress, status: projects.status, dueDate: projects.dueDate })
    .from(projects).where(and(eq(projects.orgId, orgId), ne(projects.status, "ARCHIVED"))).orderBy(desc(projects.updatedAt)).limit(8);

  const upcoming = await db.select({ id: tasks.id, title: tasks.title, dueDate: tasks.dueDate, priority: tasks.priority, status: tasks.status, projectKey: projects.key, number: tasks.number, assigneeName: users.name })
    .from(tasks).innerJoin(projects, eq(projects.id, tasks.projectId)).leftJoin(users, eq(users.id, tasks.assigneeId))
    .where(and(eq(tasks.orgId, orgId), ne(tasks.status, "DONE"), gte(tasks.dueDate, now), lte(tasks.dueDate, in14))).orderBy(tasks.dueDate).limit(8);

  const recentActivity = await db.select({ id: activityEvents.id, type: activityEvents.type, payload: activityEvents.payload, createdAt: activityEvents.createdAt, actorName: users.name, taskId: activityEvents.taskId, projectId: activityEvents.projectId })
    .from(activityEvents).leftJoin(users, eq(users.id, activityEvents.actorId)).where(eq(activityEvents.orgId, orgId)).orderBy(desc(activityEvents.createdAt)).limit(12);

  const workload = await db.select({
    userId: users.id, name: users.name,
    todo: sql<number>`count(*) filter (where ${tasks.status} = 'TODO')`.mapWith(Number),
    inProgress: sql<number>`count(*) filter (where ${tasks.status} in ('IN_PROGRESS','IN_REVIEW'))`.mapWith(Number),
    blocked: sql<number>`count(*) filter (where ${tasks.status} = 'BLOCKED')`.mapWith(Number),
    overdue: sql<number>`count(*) filter (where ${tasks.status} <> 'DONE' and ${tasks.dueDate} < now())`.mapWith(Number),
    completed30: sql<number>`count(*) filter (where ${tasks.completedAt} >= ${since30})`.mapWith(Number),
  }).from(tasks).innerJoin(users, eq(users.id, tasks.assigneeId)).where(eq(tasks.orgId, orgId)).groupBy(users.id, users.name).orderBy(users.name);

  const weekly = await db.select({
    week: sql<string>`to_char(date_trunc('week', ${tasks.completedAt}), 'YYYY-MM-DD')`,
    completed: count(),
  }).from(tasks).where(and(eq(tasks.orgId, orgId), isNotNull(tasks.completedAt), gte(tasks.completedAt, since8w)))
    .groupBy(sql`date_trunc('week', ${tasks.completedAt})`).orderBy(sql`date_trunc('week', ${tasks.completedAt})`);

  const createdWeekly = await db.select({
    week: sql<string>`to_char(date_trunc('week', ${tasks.createdAt}), 'YYYY-MM-DD')`,
    created: count(),
  }).from(tasks).where(and(eq(tasks.orgId, orgId), gte(tasks.createdAt, since8w))).groupBy(sql`date_trunc('week', ${tasks.createdAt})`);

  const weeks: Array<{ week: string; completed: number; created: number }> = [];
  for (let i = 7; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 7 * 86400_000);
    const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7)));
    const w = monday.toISOString().slice(0, 10);
    weeks.push({ week: w, completed: weekly.find((x) => x.week === w)?.completed ?? 0, created: createdWeekly.find((x) => x.week === w)?.created ?? 0 });
  }

  const productivity = taskAgg.total ? Math.round((taskAgg.completed / taskAgg.total) * 100) : 0;

  return {
    stats: {
      totalProjects: projAgg.total, activeProjects: projAgg.active, completedProjects: projAgg.completed,
      totalTasks: taskAgg.total, completedTasks: taskAgg.completed, pendingTasks: taskAgg.pending, overdueTasks: taskAgg.overdue,
      completedLast30Days: taskAgg.completedLast30, completionRate: productivity,
    },
    tasksByStatus: byStatus,
    projectProgress,
    upcomingDeadlines: upcoming,
    recentActivity,
    workload,
    weeklyThroughput: weeks,
  };
}
