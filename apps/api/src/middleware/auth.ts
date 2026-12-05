import type { NextFunction, Request, Response } from "express";
import { and, eq } from "drizzle-orm";
import { db } from "../db/client";
import { memberships } from "../db/schema";
import type { OrgRole } from "../db/schema";
import { forbidden, unauthorized, badRequest } from "../lib/errors";
import { can, type Permission } from "../lib/rbac";
import { verifyAccessToken } from "../lib/tokens";

export interface AuthUser { id: string; email: string; isPlatformAdmin: boolean }
export interface OrgContext { orgId: string; role: OrgRole }

declare module "express-serve-static-core" {
  interface Request {
    id: string;
    user?: AuthUser;
    org?: OrgContext;
  }
}

export function authenticate(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return next(unauthorized());
  try {
    const c = verifyAccessToken(header.slice(7));
    req.user = { id: c.sub, email: c.email, isPlatformAdmin: !!c.pa };
    next();
  } catch {
    next(unauthorized("Access token is invalid or expired"));
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Resolves the active tenant from the `X-Org-Id` header and verifies membership against the DB
 * on every request (so role changes and removals take effect immediately).
 * Every downstream query is scoped by `req.org.orgId`.
 */
export async function requireOrg(req: Request, _res: Response, next: NextFunction) {
  try {
    if (!req.user) throw unauthorized();
    const orgId = req.header("x-org-id");
    if (!orgId) throw badRequest("X-Org-Id header is required");
    if (!UUID_RE.test(orgId)) throw badRequest("X-Org-Id must be a UUID");
    const [m] = await db.select({ role: memberships.role }).from(memberships)
      .where(and(eq(memberships.orgId, orgId), eq(memberships.userId, req.user.id))).limit(1);
    if (!m) throw forbidden("You are not a member of this organization");
    req.org = { orgId, role: m.role };
    next();
  } catch (e) {
    next(e);
  }
}

export const requirePermission = (perm: Permission) => (req: Request, _res: Response, next: NextFunction) => {
  if (!can(req.org?.role, perm)) return next(forbidden(`Requires permission ${perm}`));
  next();
};

export function requirePlatformAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user?.isPlatformAdmin) return next(forbidden("Platform administrator only"));
  next();
}

/** Helpers used inside handlers once requireOrg has run. */
export const orgOf = (req: Request) => req.org!.orgId;
export const userOf = (req: Request) => req.user!;
