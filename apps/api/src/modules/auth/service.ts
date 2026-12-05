import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { env } from "../../config/env";
import { db } from "../../db/client";
import { invitations, memberships, organizations, refreshTokens, users } from "../../db/schema";
import { randomToken, sha256 } from "../../lib/crypto";
import { AppError, badRequest, conflict, unauthorized } from "../../lib/errors";
import { logger } from "../../lib/logger";
import { inc } from "../../lib/metrics";
import { signAccessToken } from "../../lib/tokens";
import { seedDefaultWorkflowRules } from "../workflows/service";

export const BCRYPT_ROUNDS = env.NODE_ENV === "test" ? 4 : 12;

export async function hashPassword(pw: string) { return bcrypt.hash(pw, BCRYPT_ROUNDS); }

type UserRow = typeof users.$inferSelect;
export const publicUser = (u: UserRow) => ({ id: u.id, email: u.email, name: u.name, isPlatformAdmin: u.isPlatformAdmin });

async function issueTokens(u: UserRow, familyId: string = crypto.randomUUID(), userAgent?: string) {
  const refresh = randomToken(48);
  const [row] = await db.insert(refreshTokens).values({
    userId: u.id, tokenHash: sha256(refresh), familyId,
    expiresAt: new Date(Date.now() + env.REFRESH_TTL_DAYS * 86400_000), userAgent: userAgent?.slice(0, 200),
  }).returning({ id: refreshTokens.id });
  const accessToken = signAccessToken({ sub: u.id, email: u.email, pa: u.isPlatformAdmin });
  return { accessToken, refreshToken: refresh, refreshId: row.id, expiresIn: env.JWT_ACCESS_TTL_SECONDS };
}

const DUMMY_HASH = bcrypt.hashSync("timing-equaliser", 4);

export async function login(email: string, password: string, userAgent?: string) {
  const [u] = await db.select().from(users).where(eq(users.email, email.toLowerCase()));
  // Always run bcrypt to avoid leaking which emails exist via response timing.
  const ok = await bcrypt.compare(password, u?.passwordHash ?? DUMMY_HASH);
  if (!u || !ok) {
    inc("auth_login_failures_total");
    throw unauthorized("Invalid email or password");
  }
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, u.id));
  return { user: publicUser(u), ...(await issueTokens(u, undefined, userAgent)) };
}

/**
 * Refresh-token rotation: each refresh token is single-use. Presenting a token that was already
 * rotated/revoked is treated as theft → the whole token family is revoked (forces re-login).
 */
export async function refresh(token: string, userAgent?: string) {
  const [row] = await db.select().from(refreshTokens).where(eq(refreshTokens.tokenHash, sha256(token)));
  if (!row) throw unauthorized("Invalid refresh token");
  if (row.revokedAt) {
    await db.update(refreshTokens).set({ revokedAt: new Date() }).where(and(eq(refreshTokens.familyId, row.familyId), isNull(refreshTokens.revokedAt)));
    logger.warn({ userId: row.userId, familyId: row.familyId }, "refresh token reuse detected — family revoked");
    inc("auth_refresh_reuse_detected_total");
    throw new AppError(401, "TOKEN_REUSED", "Refresh token reuse detected; please sign in again");
  }
  if (row.expiresAt < new Date()) throw unauthorized("Refresh token expired");
  const [u] = await db.select().from(users).where(eq(users.id, row.userId));
  if (!u) throw unauthorized();
  const next = await issueTokens(u, row.familyId, userAgent);
  // Conditional update guards against two concurrent refreshes both succeeding.
  const updated = await db.update(refreshTokens).set({ revokedAt: new Date(), replacedById: next.refreshId })
    .where(and(eq(refreshTokens.id, row.id), isNull(refreshTokens.revokedAt))).returning({ id: refreshTokens.id });
  if (!updated.length) {
    await db.update(refreshTokens).set({ revokedAt: new Date() }).where(eq(refreshTokens.id, next.refreshId));
    throw new AppError(401, "TOKEN_REUSED", "Refresh token already used");
  }
  return { user: publicUser(u), ...next };
}

export async function logout(token: string | undefined) {
  if (!token) return null;
  const [row] = await db.update(refreshTokens).set({ revokedAt: new Date() })
    .where(and(eq(refreshTokens.tokenHash, sha256(token)), isNull(refreshTokens.revokedAt)))
    .returning({ userId: refreshTokens.userId });
  return row?.userId ?? null;
}

export function slugify(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "org";
}

export async function createOrganization(userId: string, name: string) {
  return db.transaction(async (tx) => {
    const slug = `${slugify(name)}-${crypto.randomBytes(3).toString("hex")}`;
    const [org] = await tx.insert(organizations).values({ name, slug }).returning();
    await tx.insert(memberships).values({ orgId: org.id, userId, role: "OWNER" });
    await seedDefaultWorkflowRules(tx, org.id);
    return org;
  });
}

export async function register(input: { name: string; email: string; password: string; organizationName: string }, userAgent?: string) {
  const email = input.email.toLowerCase();
  const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (exists) throw conflict("An account with this email already exists");
  const [u] = await db.insert(users).values({ email, name: input.name, passwordHash: await hashPassword(input.password) }).returning();
  const org = await createOrganization(u.id, input.organizationName);
  return { user: publicUser(u), organization: org, ...(await issueTokens(u, undefined, userAgent)) };
}

export async function previewInvitation(token: string) {
  const [inv] = await db.select({ id: invitations.id, email: invitations.email, role: invitations.role, orgName: organizations.name, status: invitations.status, expiresAt: invitations.expiresAt })
    .from(invitations).innerJoin(organizations, eq(organizations.id, invitations.orgId))
    .where(eq(invitations.tokenHash, sha256(token)));
  if (!inv || inv.status !== "PENDING" || inv.expiresAt < new Date()) throw badRequest("Invitation is invalid or has expired");
  const [u] = await db.select({ id: users.id }).from(users).where(eq(users.email, inv.email));
  return { email: inv.email, role: inv.role, organizationName: inv.orgName, accountExists: !!u };
}

/** Accepts an invitation atomically: creates the account if needed and the membership. */
export async function acceptInvitation(input: { token: string; name?: string; password: string }, userAgent?: string) {
  const result = await db.transaction(async (tx) => {
    const [inv] = await tx.select().from(invitations)
      .where(and(eq(invitations.tokenHash, sha256(input.token)), eq(invitations.status, "PENDING"), gt(invitations.expiresAt, new Date())))
      .for("update");
    if (!inv) throw badRequest("Invitation is invalid or has expired");
    let [u] = await tx.select().from(users).where(eq(users.email, inv.email));
    if (u) {
      if (!(await bcrypt.compare(input.password, u.passwordHash))) throw unauthorized("Password does not match existing account");
    } else {
      if (!input.name) throw badRequest("Name is required to create your account");
      [u] = await tx.insert(users).values({ email: inv.email, name: input.name, passwordHash: await hashPassword(input.password) }).returning();
    }
    await tx.insert(memberships).values({ orgId: inv.orgId, userId: u.id, role: inv.role }).onConflictDoNothing();
    await tx.update(invitations).set({ status: "ACCEPTED", acceptedAt: new Date() }).where(eq(invitations.id, inv.id));
    return { u, orgId: inv.orgId, role: inv.role };
  });
  return { user: publicUser(result.u), orgId: result.orgId, role: result.role, ...(await issueTokens(result.u, undefined, userAgent)) };
}

export async function me(userId: string) {
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (!u) throw unauthorized();
  const orgs = await db.select({ id: organizations.id, name: organizations.name, slug: organizations.slug, plan: organizations.plan, role: memberships.role })
    .from(memberships).innerJoin(organizations, eq(organizations.id, memberships.orgId))
    .where(eq(memberships.userId, userId)).orderBy(organizations.name);
  return { user: publicUser(u), organizations: orgs };
}
