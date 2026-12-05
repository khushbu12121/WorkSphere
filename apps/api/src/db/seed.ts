/**
 * Synthetic demo data (no real personal data). Resets all tables — development only.
 * Run: npm run db:seed
 */
import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import { db, pool } from "./client";
import * as s from "./schema";
import { DEFAULT_RULES } from "../modules/workflows/service";

export const DEMO_PASSWORD = "Password123!";

let seed = 42;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000);
const daysAhead = (n: number) => new Date(Date.now() + n * 86400_000);

export async function seedDatabase() {
  await db.execute(sql`TRUNCATE users, organizations, job_records, webhook_events, audit_logs RESTART IDENTITY CASCADE`);
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);

  const mk = async (email: string, name: string, isPlatformAdmin = false) =>
    (await db.insert(s.users).values({ email, name, passwordHash: hash, isPlatformAdmin }).returning())[0];
  const admin = await mk("admin@worksphere.test", "Priya Admin", true);
  const owner = await mk("owner@acme.test", "Olivia Owner");
  const pm = await mk("pm@acme.test", "Marcus Manager");
  const dev1 = await mk("dev1@acme.test", "Dana Developer");
  const dev2 = await mk("dev2@acme.test", "Ravi Engineer");
  const designer = await mk("design@acme.test", "Sofia Designer");
  const auditor = await mk("auditor@acme.test", "Arjun Auditor");
  const gOwner = await mk("owner@globex.test", "Grace Globex");
  const gMember = await mk("member@globex.test", "Hank Member");

  const org = async (name: string, slug: string, plan = "PRO") => (await db.insert(s.organizations).values({ name, slug, plan }).returning())[0];
  const acme = await org("Acme Labs", "acme-labs");
  const globex = await org("Globex Corporation", "globex", "FREE");
  const hq = await org("WorkSphere HQ", "worksphere-hq", "ENTERPRISE");

  await db.insert(s.memberships).values([
    { orgId: acme.id, userId: owner.id, role: "OWNER" },
    { orgId: acme.id, userId: pm.id, role: "PROJECT_MANAGER" },
    { orgId: acme.id, userId: dev1.id, role: "MEMBER" },
    { orgId: acme.id, userId: dev2.id, role: "MEMBER" },
    { orgId: acme.id, userId: designer.id, role: "MEMBER" },
    { orgId: acme.id, userId: auditor.id, role: "AUDITOR" },
    { orgId: globex.id, userId: gOwner.id, role: "OWNER" },
    { orgId: globex.id, userId: gMember.id, role: "MEMBER" },
    { orgId: globex.id, userId: pm.id, role: "MEMBER" }, // multi-org user → demonstrates org switching
    { orgId: hq.id, userId: admin.id, role: "OWNER" },
  ]);
  for (const o of [acme, globex, hq]) await db.insert(s.workflowRules).values(DEFAULT_RULES.map((r) => ({ ...r, orgId: o.id })));

  const [eng] = await db.insert(s.teams).values({ orgId: acme.id, name: "Engineering", description: "Product engineering squad" }).returning();
  const [des] = await db.insert(s.teams).values({ orgId: acme.id, name: "Design", description: "UX & visual design" }).returning();
  await db.insert(s.teamMembers).values([
    { teamId: eng.id, userId: dev1.id, orgId: acme.id }, { teamId: eng.id, userId: dev2.id, orgId: acme.id }, { teamId: eng.id, userId: pm.id, orgId: acme.id },
    { teamId: des.id, userId: designer.id, orgId: acme.id },
  ]);
  await db.insert(s.teams).values({ orgId: globex.id, name: "Operations" });

  const titles = ["Set up CI pipeline", "Design login screen", "Implement REST endpoint", "Write API tests", "Fix pagination bug", "Accessibility audit", "Database index tuning",
    "Update onboarding copy", "Refactor auth middleware", "Kanban drag & drop", "Email templates", "Load testing", "Dark mode polish", "Webhook retries", "Export CSV report",
    "Usability interviews", "Mobile layout fixes", "Error boundary handling", "Docs: deployment guide", "Security review", "Analytics charts", "Notification preferences"];
  const labels = ["frontend", "backend", "bug", "ux", "infra", "docs", "security", "performance"];
  const categories = ["Feature", "Bug", "Chore", "Research"];

  async function project(o: typeof acme, name: string, key: string, status: "ACTIVE" | "PLANNING" | "COMPLETED" | "ON_HOLD", manager: typeof owner, team: Array<typeof owner>, nTasks: number, startAgo: number, dueIn: number) {
    const [p] = await db.insert(s.projects).values({ orgId: o.id, name, key, status, description: `${name} — synthetic demo project for WorkSphere.`, managerId: manager.id, startDate: daysAgo(startAgo), dueDate: daysAhead(dueIn) }).returning();
    await db.insert(s.projectMembers).values([...new Set([manager, ...team])].map((u) => ({ projectId: p.id, userId: u.id, orgId: o.id })));
    const ms = await db.insert(s.milestones).values([
      { orgId: o.id, projectId: p.id, name: "Discovery & design", dueDate: daysAgo(Math.max(1, startAgo - 14)), status: "COMPLETED", completedAt: daysAgo(Math.max(1, startAgo - 15)) },
      { orgId: o.id, projectId: p.id, name: "Beta release", dueDate: daysAhead(Math.max(3, Math.floor(dueIn / 2))) },
      { orgId: o.id, projectId: p.id, name: "General availability", dueDate: daysAhead(dueIn) },
    ]).returning();
    await db.insert(s.activityEvents).values({ orgId: o.id, projectId: p.id, actorId: manager.id, type: "project.created", payload: { name }, createdAt: daysAgo(startAgo) });
    let done = 0;
    for (let i = 1; i <= nTasks; i++) {
      const createdAgo = Math.floor(rnd() * Math.min(startAgo, 55)) + 1;
      const r = rnd();
      const st = status === "COMPLETED" ? "DONE" : r < 0.4 ? "DONE" : r < 0.6 ? "IN_PROGRESS" : r < 0.7 ? "IN_REVIEW" : r < 0.76 ? "BLOCKED" : "TODO";
      const assignee = rnd() < 0.9 ? pick(team) : null;
      const startedAgo = st === "TODO" ? null : Math.max(0, createdAgo - Math.floor(rnd() * 3));
      const completedAgo = st === "DONE" ? Math.max(0, (startedAgo ?? createdAgo) - Math.floor(rnd() * 9) - 1) : null;
      const due = rnd() < 0.25 && st !== "DONE" ? daysAgo(Math.floor(rnd() * 6) + 1) : daysAhead(Math.floor(rnd() * 30) - 3);
      if (st === "DONE") done++;
      const [t] = await db.insert(s.tasks).values({
        orgId: o.id, projectId: p.id, number: i, title: `${pick(titles)}`, description: "Synthetic task generated by the seed script.",
        status: st, priority: pick(["LOW", "MEDIUM", "MEDIUM", "HIGH", "URGENT"] as const), category: pick(categories),
        labels: [...new Set([pick(labels), ...(rnd() < 0.4 ? [pick(labels)] : [])])], assigneeId: assignee?.id ?? null, reporterId: manager.id,
        milestoneId: pick(ms).id, dueDate: due, createdAt: daysAgo(createdAgo), updatedAt: daysAgo(completedAgo ?? Math.max(0, createdAgo - 1)),
        startedAt: startedAgo !== null ? daysAgo(startedAgo) : null, completedAt: completedAgo !== null ? daysAgo(completedAgo) : null, position: i, version: st === "TODO" ? 1 : st === "DONE" ? 3 : 2,
      }).returning();
      const ev: Array<typeof s.activityEvents.$inferInsert> = [{ orgId: o.id, projectId: p.id, taskId: t.id, actorId: manager.id, type: "task.created", payload: { title: t.title, status: "TODO" }, createdAt: daysAgo(createdAgo) }];
      if (startedAgo !== null) ev.push({ orgId: o.id, projectId: p.id, taskId: t.id, actorId: assignee?.id ?? manager.id, type: "task.updated", payload: { changes: { status: { from: "TODO", to: "IN_PROGRESS" } }, version: 2 }, createdAt: daysAgo(startedAgo) });
      if (completedAgo !== null) ev.push({ orgId: o.id, projectId: p.id, taskId: t.id, actorId: assignee?.id ?? manager.id, type: "task.updated", payload: { changes: { status: { from: "IN_PROGRESS", to: "DONE" } }, version: 3 }, createdAt: daysAgo(completedAgo) });
      await db.insert(s.activityEvents).values(ev);
      if (rnd() < 0.5) await db.insert(s.subtasks).values([{ orgId: o.id, taskId: t.id, title: "Draft implementation", done: st === "DONE" || rnd() < 0.5 }, { orgId: o.id, taskId: t.id, title: "Peer review", done: st === "DONE" }]);
      if (rnd() < 0.35) await db.insert(s.comments).values({ orgId: o.id, taskId: t.id, authorId: pick(team).id, body: pick(["Looks good, moving forward.", "Can we clarify the acceptance criteria?", "Blocked on API review — will update tomorrow.", "Pushed a first version, feedback welcome."]), createdAt: daysAgo(Math.max(0, createdAgo - 1)) });
    }
    await db.update(s.projects).set({ progress: Math.round((done / nTasks) * 100), taskCounter: nTasks }).where(sql`${s.projects.id} = ${p.id}`);
    return p;
  }

  const web = await project(acme, "Website Redesign", "WEB", "ACTIVE", pm, [dev1, dev2, designer], 18, 50, 35);
  await project(acme, "Mobile App v2", "MOB", "ACTIVE", pm, [dev1, dev2], 14, 40, 60);
  await project(acme, "Data Platform Migration", "DATA", "ACTIVE", owner, [dev2, pm], 10, 30, 20);
  await project(acme, "Q3 Marketing Site", "MKT", "COMPLETED", owner, [designer, dev1], 6, 70, -5);
  await project(acme, "Customer Portal", "PORT", "PLANNING", pm, [dev1, designer], 4, 5, 90);
  await project(globex, "ERP Rollout", "ERP", "ACTIVE", gOwner, [gMember, pm], 10, 45, 30);
  await project(globex, "Warehouse Automation", "WH", "PLANNING", gOwner, [gMember], 5, 10, 75);

  await db.insert(s.notifications).values([
    { orgId: acme.id, userId: dev1.id, type: "TASK_ASSIGNED", title: "New task assigned: Design login screen", link: `/projects/${web.id}`, idempotencyKey: "seed:n1" },
    { orgId: acme.id, userId: dev1.id, type: "TASK_OVERDUE", title: "Overdue: Fix pagination bug", idempotencyKey: "seed:n2" },
    { orgId: acme.id, userId: pm.id, type: "MILESTONE_COMPLETED", title: "Milestone completed: Discovery & design", link: `/projects/${web.id}`, idempotencyKey: "seed:n3" },
    { orgId: acme.id, userId: owner.id, type: "TASK_COMMENT", title: "New comment on Security review", idempotencyKey: "seed:n4", readAt: new Date() },
  ]);
  await db.insert(s.auditLogs).values([
    { orgId: acme.id, actorId: owner.id, action: "org.created", entityType: "organization", entityId: acme.id, metadata: { name: acme.name }, createdAt: daysAgo(80) },
    { orgId: acme.id, actorId: owner.id, action: "invitation.created", entityType: "invitation", metadata: { email: "pm@acme.test", role: "PROJECT_MANAGER" }, createdAt: daysAgo(79) },
    { orgId: acme.id, actorId: owner.id, action: "member.role_changed", entityType: "membership", entityId: auditor.id, metadata: { from: "MEMBER", to: "AUDITOR" }, createdAt: daysAgo(60) },
    { orgId: acme.id, actorId: pm.id, action: "project.created", entityType: "project", entityId: web.id, metadata: { name: web.name, key: web.key }, createdAt: daysAgo(50) },
    { orgId: globex.id, actorId: gOwner.id, action: "org.created", entityType: "organization", entityId: globex.id, metadata: { name: globex.name }, createdAt: daysAgo(60) },
  ]);
  return { acme, globex, hq, users: { admin, owner, pm, dev1, dev2, designer, auditor, gOwner, gMember } };
}

if (require.main === module) {
  seedDatabase()
    .then(() => {
      console.log(`✔ seeded. Demo password for every account: ${DEMO_PASSWORD}`);
      return pool.end();
    })
    .catch((e) => { console.error(e); process.exit(1); });
}
