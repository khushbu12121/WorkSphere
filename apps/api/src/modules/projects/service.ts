import { and, eq } from "drizzle-orm";
import { db } from "../../db/client";
import { comments, milestones, projectMembers, projects } from "../../db/schema";
import type { OrgRole } from "../../db/schema";
import { recordActivity } from "../../lib/audit";
import { badRequest, forbidden, notFound } from "../../lib/errors";
import { toOrg } from "../../lib/realtime";
import { buildIcs } from "../../integrations/calendar";
import { dispatch } from "../../jobs/queue";
import { runWorkflows } from "../workflows/engine";
import { projectRepo } from "./repository";

export interface Actor { id: string; role: OrgRole }

export async function getProjectOr404(orgId: string, id: string) {
  const p = await projectRepo.findById(orgId, id);
  if (!p) throw notFound("Project");
  return p;
}

/** Resource-level rule: owners manage any project; project managers only the projects they manage. */
export function assertCanManage(p: { managerId: string | null }, actor: Actor) {
  if (actor.role === "OWNER") return;
  if (actor.role === "PROJECT_MANAGER" && p.managerId === actor.id) return;
  throw forbidden("Only the organization owner or this project's manager can do this");
}

async function assertUsersInOrg(orgId: string, ids: string[]) {
  const uniq = [...new Set(ids)];
  const found = await projectRepo.usersInOrg(orgId, uniq);
  if (found.length !== uniq.length) throw badRequest("One or more users are not members of this organization");
}

export const listProjects = projectRepo.list;

export async function getProject(orgId: string, id: string) {
  const p = await getProjectOr404(orgId, id);
  const [members, ms, counts] = await Promise.all([projectRepo.members(orgId, id), projectRepo.milestones(orgId, id), projectRepo.statusCounts(orgId, id)]);
  const manager = members.find((m) => m.userId === p.managerId) ?? null;
  return { ...p, manager, members, milestones: ms, taskCounts: Object.fromEntries(counts.map((c) => [c.status, c.n])) };
}

export async function createProject(orgId: string, actor: Actor, input: {
  name: string; key: string; description?: string; status: string; startDate?: Date; dueDate?: Date; managerId?: string; memberIds: string[];
}) {
  const managerId = input.managerId ?? actor.id;
  const memberIds = [...new Set([managerId, actor.id, ...input.memberIds])];
  await assertUsersInOrg(orgId, memberIds);
  const p = await db.transaction(async (tx) => {
    const [p] = await tx.insert(projects).values({
      orgId, name: input.name, key: input.key, description: input.description, status: input.status as never,
      startDate: input.startDate, dueDate: input.dueDate, managerId,
    }).returning();
    await tx.insert(projectMembers).values(memberIds.map((userId) => ({ projectId: p.id, userId, orgId })));
    await recordActivity({ orgId, projectId: p.id, actorId: actor.id, type: "project.created", payload: { name: p.name } }, tx);
    return p;
  });
  await toOrg(orgId, "project:updated", { id: p.id });
  return p;
}

export async function updateProject(orgId: string, actor: Actor, id: string, data: Record<string, unknown>) {
  const existing = await getProjectOr404(orgId, id);
  assertCanManage(existing, actor);
  if (data.managerId) await assertUsersInOrg(orgId, [data.managerId as string]);
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [k, v] of Object.entries(data)) {
    const before = (existing as Record<string, unknown>)[k];
    if (String(before ?? "") !== String(v ?? "")) changes[k] = { from: before, to: v };
  }
  const p = await db.transaction(async (tx) => {
    const [p] = await tx.update(projects).set(data).where(and(eq(projects.id, id), eq(projects.orgId, orgId))).returning();
    if (data.managerId) await tx.insert(projectMembers).values({ projectId: id, userId: data.managerId as string, orgId }).onConflictDoNothing();
    if (Object.keys(changes).length) await recordActivity({ orgId, projectId: id, actorId: actor.id, type: "project.updated", payload: { changes } }, tx);
    return p;
  });
  await toOrg(orgId, "project:updated", { id });
  return { project: p, changes };
}

export async function deleteProject(orgId: string, actor: Actor, id: string) {
  const p = await getProjectOr404(orgId, id);
  assertCanManage(p, actor);
  await db.delete(projects).where(and(eq(projects.id, id), eq(projects.orgId, orgId)));
  await toOrg(orgId, "project:deleted", { id });
  return p;
}

export async function addMember(orgId: string, actor: Actor, projectId: string, userId: string) {
  const p = await getProjectOr404(orgId, projectId);
  assertCanManage(p, actor);
  await assertUsersInOrg(orgId, [userId]);
  await db.transaction(async (tx) => {
    await tx.insert(projectMembers).values({ projectId, userId, orgId }).onConflictDoNothing();
    await recordActivity({ orgId, projectId, actorId: actor.id, type: "project.member_added", payload: { userId } }, tx);
  });
}

export async function removeMember(orgId: string, actor: Actor, projectId: string, userId: string) {
  const p = await getProjectOr404(orgId, projectId);
  assertCanManage(p, actor);
  if (p.managerId === userId) throw badRequest("Reassign the project manager before removing them");
  await db.transaction(async (tx) => {
    await tx.delete(projectMembers).where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId), eq(projectMembers.orgId, orgId)));
    await recordActivity({ orgId, projectId, actorId: actor.id, type: "project.member_removed", payload: { userId } }, tx);
  });
}

// ── Milestones ─────────────────────────────────────────────
export async function createMilestone(orgId: string, actor: Actor, projectId: string, input: { name: string; dueDate?: Date }) {
  const p = await getProjectOr404(orgId, projectId);
  assertCanManage(p, actor);
  return db.transaction(async (tx) => {
    const [m] = await tx.insert(milestones).values({ orgId, projectId, name: input.name, dueDate: input.dueDate }).returning();
    await recordActivity({ orgId, projectId, actorId: actor.id, type: "milestone.created", payload: { name: m.name } }, tx);
    return m;
  });
}

export async function updateMilestone(orgId: string, actor: Actor, id: string, data: { name?: string; dueDate?: Date | null; status?: "OPEN" | "COMPLETED" }) {
  const [m] = await db.select().from(milestones).where(and(eq(milestones.id, id), eq(milestones.orgId, orgId)));
  if (!m) throw notFound("Milestone");
  assertCanManage(await getProjectOr404(orgId, m.projectId), actor);
  const completing = data.status === "COMPLETED" && m.status !== "COMPLETED";
  const { updated, keys } = await db.transaction(async (tx) => {
    const [updated] = await tx.update(milestones).set({ ...data, ...(data.status ? { completedAt: data.status === "COMPLETED" ? new Date() : null } : {}) })
      .where(and(eq(milestones.id, id), eq(milestones.orgId, orgId))).returning();
    let keys: string[] = [];
    if (completing) {
      await recordActivity({ orgId, projectId: m.projectId, actorId: actor.id, type: "milestone.completed", payload: { name: m.name } }, tx);
      keys = await runWorkflows(tx, { orgId, trigger: "MILESTONE_COMPLETED", actorId: actor.id, milestone: updated });
    }
    return { updated, keys };
  });
  await dispatch(keys);
  return updated;
}

export async function deleteMilestone(orgId: string, actor: Actor, id: string) {
  const [m] = await db.select().from(milestones).where(and(eq(milestones.id, id), eq(milestones.orgId, orgId)));
  if (!m) throw notFound("Milestone");
  assertCanManage(await getProjectOr404(orgId, m.projectId), actor);
  await db.delete(milestones).where(and(eq(milestones.id, id), eq(milestones.orgId, orgId)));
}

export async function addProjectComment(orgId: string, actorId: string, projectId: string, body: string) {
  await getProjectOr404(orgId, projectId);
  return db.transaction(async (tx) => {
    const [c] = await tx.insert(comments).values({ orgId, projectId, authorId: actorId, body }).returning();
    await recordActivity({ orgId, projectId, actorId, type: "project.commented", payload: { commentId: c.id } }, tx);
    return c;
  });
}

export async function calendar(orgId: string, appUrl: string, projectId?: string) {
  let name = "WorkSphere";
  if (projectId) name = `WorkSphere — ${(await getProjectOr404(orgId, projectId)).name}`;
  const { ts, ms } = await projectRepo.calendarItems(orgId, projectId);
  return buildIcs(name, [
    ...ts.map((t) => ({ uid: `task-${t.id}`, title: `[${t.key}-${t.number}] ${t.title} (${t.status})`, date: t.dueDate!, url: `${appUrl}/tasks/${t.id}` })),
    ...ms.map((m) => ({ uid: `milestone-${m.id}`, title: `◆ Milestone: ${m.name}`, date: m.dueDate!, description: `Status: ${m.status}` })),
  ]);
}
