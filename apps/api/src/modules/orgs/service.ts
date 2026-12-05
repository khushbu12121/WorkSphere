import { and, asc, count, desc, eq, inArray } from "drizzle-orm";
import { env } from "../../config/env";
import { db } from "../../db/client";
import { invitations, memberships, organizations, teamMembers, teams, users } from "../../db/schema";
import type { OrgRole } from "../../db/schema";
import { randomToken, sha256 } from "../../lib/crypto";
import { badRequest, conflict, forbidden, notFound } from "../../lib/errors";
import { dispatch, stageJob } from "../../jobs/queue";

export async function getOrg(orgId: string) {
  const [o] = await db.select().from(organizations).where(eq(organizations.id, orgId));
  if (!o) throw notFound("Organization");
  const [{ n }] = await db.select({ n: count() }).from(memberships).where(eq(memberships.orgId, orgId));
  return { ...o, memberCount: n };
}

export async function updateOrg(orgId: string, name: string) {
  const [o] = await db.update(organizations).set({ name }).where(eq(organizations.id, orgId)).returning();
  return o;
}

export async function listMembers(orgId: string) {
  return db.select({ userId: users.id, name: users.name, email: users.email, role: memberships.role, joinedAt: memberships.createdAt, lastLoginAt: users.lastLoginAt })
    .from(memberships).innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.orgId, orgId)).orderBy(asc(users.name));
}

async function ownerCount(orgId: string) {
  const [{ n }] = await db.select({ n: count() }).from(memberships).where(and(eq(memberships.orgId, orgId), eq(memberships.role, "OWNER")));
  return n;
}

export async function changeRole(orgId: string, userId: string, role: OrgRole) {
  const [m] = await db.select().from(memberships).where(and(eq(memberships.orgId, orgId), eq(memberships.userId, userId)));
  if (!m) throw notFound("Member");
  if (m.role === "OWNER" && role !== "OWNER" && (await ownerCount(orgId)) <= 1) throw conflict("An organization must keep at least one owner");
  await db.update(memberships).set({ role }).where(eq(memberships.id, m.id));
  return { userId, previousRole: m.role, role };
}

export async function removeMember(orgId: string, userId: string, actorId: string) {
  if (userId === actorId) throw badRequest("You cannot remove yourself");
  const [m] = await db.select().from(memberships).where(and(eq(memberships.orgId, orgId), eq(memberships.userId, userId)));
  if (!m) throw notFound("Member");
  if (m.role === "OWNER" && (await ownerCount(orgId)) <= 1) throw conflict("Cannot remove the last owner");
  await db.delete(memberships).where(eq(memberships.id, m.id));
  return m;
}

export async function listInvitations(orgId: string) {
  return db.select({ id: invitations.id, email: invitations.email, role: invitations.role, status: invitations.status, expiresAt: invitations.expiresAt, createdAt: invitations.createdAt })
    .from(invitations).where(eq(invitations.orgId, orgId)).orderBy(desc(invitations.createdAt));
}

export async function invite(orgId: string, inviter: { id: string; role: OrgRole }, email: string, role: OrgRole) {
  // Least privilege: only owners may invite owners.
  if (role === "OWNER" && inviter.role !== "OWNER") throw forbidden("Only owners can invite owners");
  email = email.toLowerCase();
  const existingMember = await db.select({ id: memberships.id }).from(memberships).innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.orgId, orgId), eq(users.email, email)));
  if (existingMember.length) throw conflict("This user is already a member");
  const token = randomToken(32);
  const [org] = await db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, orgId));
  const link = `${env.APP_URL}/invite/${token}`;
  const { inv, key } = await db.transaction(async (tx) => {
    await tx.update(invitations).set({ status: "REVOKED" }).where(and(eq(invitations.orgId, orgId), eq(invitations.email, email), eq(invitations.status, "PENDING")));
    const [inv] = await tx.insert(invitations).values({ orgId, email, role, tokenHash: sha256(token), invitedById: inviter.id, expiresAt: new Date(Date.now() + 7 * 86400_000) }).returning();
    const key = await stageJob(tx, { queue: "email", name: "send", orgId, key: `invite:${inv.id}:email`, payload: { to: email, subject: `You're invited to ${org.name} on WorkSphere`, text: `You have been invited to join ${org.name} as ${role}. Accept: ${link}` } });
    return { inv, key };
  });
  await dispatch([key]);
  return { id: inv.id, email, role, status: inv.status, expiresAt: inv.expiresAt, ...(env.NODE_ENV !== "production" ? { inviteUrl: link } : {}) };
}

export async function revokeInvitation(orgId: string, id: string) {
  const [i] = await db.update(invitations).set({ status: "REVOKED" }).where(and(eq(invitations.id, id), eq(invitations.orgId, orgId), eq(invitations.status, "PENDING"))).returning();
  if (!i) throw notFound("Invitation");
  return i;
}

// ── Teams ─────────────────────────────────────────────────────────────
export async function listTeams(orgId: string) {
  const ts = await db.select().from(teams).where(eq(teams.orgId, orgId)).orderBy(asc(teams.name));
  const mem = ts.length ? await db.select({ teamId: teamMembers.teamId, userId: users.id, name: users.name, email: users.email })
    .from(teamMembers).innerJoin(users, eq(users.id, teamMembers.userId))
    .where(and(eq(teamMembers.orgId, orgId), inArray(teamMembers.teamId, ts.map((t) => t.id)))) : [];
  return ts.map((t) => ({ ...t, members: mem.filter((m) => m.teamId === t.id).map(({ teamId: _t, ...m }) => m) }));
}

async function getTeam(orgId: string, id: string) {
  const [t] = await db.select().from(teams).where(and(eq(teams.id, id), eq(teams.orgId, orgId)));
  if (!t) throw notFound("Team");
  return t;
}

export async function createTeam(orgId: string, name: string, description?: string) {
  const [t] = await db.insert(teams).values({ orgId, name, description }).returning();
  return t;
}

export async function updateTeam(orgId: string, id: string, data: { name?: string; description?: string }) {
  await getTeam(orgId, id);
  const [t] = await db.update(teams).set(data).where(and(eq(teams.id, id), eq(teams.orgId, orgId))).returning();
  return t;
}

export async function deleteTeam(orgId: string, id: string) {
  await getTeam(orgId, id);
  await db.delete(teams).where(and(eq(teams.id, id), eq(teams.orgId, orgId)));
}

export async function assertMember(orgId: string, userId: string) {
  const [m] = await db.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.orgId, orgId), eq(memberships.userId, userId)));
  if (!m) throw badRequest("User is not a member of this organization");
}

export async function addTeamMember(orgId: string, teamId: string, userId: string) {
  await getTeam(orgId, teamId);
  await assertMember(orgId, userId);
  await db.insert(teamMembers).values({ orgId, teamId, userId }).onConflictDoNothing();
}

export async function removeTeamMember(orgId: string, teamId: string, userId: string) {
  await getTeam(orgId, teamId);
  await db.delete(teamMembers).where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId), eq(teamMembers.orgId, orgId)));
}
