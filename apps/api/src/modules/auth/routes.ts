import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { env } from "../../config/env";
import { audit, auditForUserOrgs } from "../../lib/audit";
import { db } from "../../db/client";
import { users } from "../../db/schema";
import { eq } from "drizzle-orm";
import { unauthorized } from "../../lib/errors";
import { asyncHandler } from "../../lib/http";
import { authenticate } from "../../middleware/auth";
import { validate } from "../../middleware/common";
import * as svc from "./service";

export const REFRESH_COOKIE = "ws_refresh";
const cookieBase = { httpOnly: true, secure: env.COOKIE_SECURE, sameSite: "lax" as const, path: "/api/v1/auth" };

function setSession(res: Response, refreshToken: string) {
  res.cookie(REFRESH_COOKIE, refreshToken, { ...cookieBase, maxAge: env.REFRESH_TTL_DAYS * 86400_000 });
  // Non-sensitive presence marker so the Next.js middleware can redirect logged-out users.
  res.cookie("ws_session", "1", { httpOnly: false, secure: env.COOKIE_SECURE, sameSite: "lax", path: "/", maxAge: env.REFRESH_TTL_DAYS * 86400_000 });
}
function clearSession(res: Response) {
  res.clearCookie(REFRESH_COOKIE, cookieBase);
  res.clearCookie("ws_session", { path: "/" });
}
const readRefresh = (req: Request): string | undefined => req.cookies?.[REFRESH_COOKIE] ?? req.body?.refreshToken;

const password = z.string().min(8, "Password must be at least 8 characters").max(128);
const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1).max(128) });
const registerSchema = z.object({ name: z.string().trim().min(2).max(80), email: z.string().email(), password, organizationName: z.string().trim().min(2).max(80) });
const acceptSchema = z.object({ token: z.string().min(10), name: z.string().trim().min(2).max(80).optional(), password });

// Brute-force protection: only failed attempts count (successful logins/refreshes do not consume the budget).
const authLimiter = rateLimit({ windowMs: 60_000, limit: env.NODE_ENV === "test" ? 1000 : 20, skipSuccessfulRequests: true, standardHeaders: "draft-7", legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Too many authentication attempts, try again in a minute" } } });

export const authRouter = Router();
authRouter.use(authLimiter);

authRouter.post("/register", validate({ body: registerSchema }), asyncHandler(async (req, res) => {
  const r = await svc.register(req.body, req.get("user-agent"));
  await audit({ orgId: r.organization.id, actorId: r.user.id, action: "org.created", entityType: "organization", entityId: r.organization.id, metadata: { name: r.organization.name } }, req);
  setSession(res, r.refreshToken);
  res.status(201).json({ data: { user: r.user, organization: r.organization, accessToken: r.accessToken, expiresIn: r.expiresIn } });
}));

authRouter.post("/login", validate({ body: loginSchema }), asyncHandler(async (req, res) => {
  try {
    const r = await svc.login(req.body.email, req.body.password, req.get("user-agent"));
    await auditForUserOrgs(r.user.id, { actorId: r.user.id, action: "auth.login", entityType: "user", entityId: r.user.id }, req);
    setSession(res, r.refreshToken);
    res.json({ data: { user: r.user, accessToken: r.accessToken, expiresIn: r.expiresIn } });
  } catch (e) {
    const email = String(req.body.email).toLowerCase();
    const [known] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (known) await auditForUserOrgs(known.id, { action: "auth.login_failed", entityType: "user", entityId: known.id, metadata: { email } }, req);
    else await audit({ action: "auth.login_failed", entityType: "user", metadata: { email } }, req);
    throw e;
  }
}));

authRouter.post("/refresh", asyncHandler(async (req, res) => {
  const token = readRefresh(req);
  if (!token) throw unauthorized("No refresh token");
  try {
    const r = await svc.refresh(token, req.get("user-agent"));
    setSession(res, r.refreshToken);
    res.json({ data: { user: r.user, accessToken: r.accessToken, expiresIn: r.expiresIn } });
  } catch (e) {
    clearSession(res);
    throw e;
  }
}));

authRouter.post("/logout", asyncHandler(async (req, res) => {
  const userId = await svc.logout(readRefresh(req));
  if (userId) await auditForUserOrgs(userId, { actorId: userId, action: "auth.logout", entityType: "user", entityId: userId }, req);
  clearSession(res);
  res.status(204).end();
}));

authRouter.get("/invitations/:token", asyncHandler(async (req, res) => {
  res.json({ data: await svc.previewInvitation(req.params.token) });
}));

authRouter.post("/accept-invite", validate({ body: acceptSchema }), asyncHandler(async (req, res) => {
  const r = await svc.acceptInvitation(req.body, req.get("user-agent"));
  await audit({ orgId: r.orgId, actorId: r.user.id, action: "invitation.accepted", entityType: "membership", entityId: r.user.id, metadata: { role: r.role } }, req);
  setSession(res, r.refreshToken);
  res.json({ data: { user: r.user, orgId: r.orgId, accessToken: r.accessToken, expiresIn: r.expiresIn } });
}));

export const meRouter = Router();
meRouter.get("/", authenticate, asyncHandler(async (req, res) => {
  res.json({ data: await svc.me(req.user!.id) });
}));
