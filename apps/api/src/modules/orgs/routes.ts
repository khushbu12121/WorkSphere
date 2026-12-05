import { Router } from "express";
import { z } from "zod";
import { orgRole } from "../../db/schema";
import { audit } from "../../lib/audit";
import { asyncHandler } from "../../lib/http";
import { authenticate, orgOf, requirePermission } from "../../middleware/auth";
import { validate } from "../../middleware/common";
import { createOrganization } from "../auth/service";
import * as svc from "./service";

const uuidParam = (k: string) => z.object({ [k]: z.string().uuid() });
const roleEnum = z.enum(orgRole.enumValues);

/** POST /api/v1/orgs — any authenticated user can create an organization and becomes its owner. */
export const orgsRouter = Router();
orgsRouter.post("/", authenticate, validate({ body: z.object({ name: z.string().trim().min(2).max(80) }) }), asyncHandler(async (req, res) => {
  const org = await createOrganization(req.user!.id, req.body.name);
  await audit({ orgId: org.id, actorId: req.user!.id, action: "org.created", entityType: "organization", entityId: org.id, metadata: { name: org.name } }, req);
  res.status(201).json({ data: { ...org, role: "OWNER" } });
}));

/** /api/v1/org — the active organization (from X-Org-Id). */
export const orgRouter = Router();
orgRouter.get("/", asyncHandler(async (req, res) => { res.json({ data: { ...(await svc.getOrg(orgOf(req))), role: req.org!.role } }); }));

orgRouter.patch("/", requirePermission("org:update"), validate({ body: z.object({ name: z.string().trim().min(2).max(80) }) }), asyncHandler(async (req, res) => {
  const o = await svc.updateOrg(orgOf(req), req.body.name);
  await audit({ orgId: o.id, actorId: req.user!.id, action: "org.updated", entityType: "organization", entityId: o.id, metadata: { name: o.name } }, req);
  res.json({ data: o });
}));

orgRouter.get("/members", requirePermission("members:read"), asyncHandler(async (req, res) => { res.json({ data: await svc.listMembers(orgOf(req)) }); }));

orgRouter.patch("/members/:userId", requirePermission("members:manage"), validate({ params: uuidParam("userId"), body: z.object({ role: roleEnum }) }), asyncHandler(async (req, res) => {
  const r = await svc.changeRole(orgOf(req), req.params.userId, req.body.role);
  await audit({ orgId: orgOf(req), actorId: req.user!.id, action: "member.role_changed", entityType: "membership", entityId: r.userId, metadata: { from: r.previousRole, to: r.role } }, req);
  res.json({ data: r });
}));

orgRouter.delete("/members/:userId", requirePermission("members:manage"), validate({ params: uuidParam("userId") }), asyncHandler(async (req, res) => {
  const m = await svc.removeMember(orgOf(req), req.params.userId, req.user!.id);
  await audit({ orgId: orgOf(req), actorId: req.user!.id, action: "member.removed", entityType: "membership", entityId: req.params.userId, metadata: { role: m.role } }, req);
  res.status(204).end();
}));

orgRouter.get("/invitations", requirePermission("members:invite"), asyncHandler(async (req, res) => { res.json({ data: await svc.listInvitations(orgOf(req)) }); }));

orgRouter.post("/invitations", requirePermission("members:invite"), validate({ body: z.object({ email: z.string().email(), role: roleEnum.default("MEMBER") }) }), asyncHandler(async (req, res) => {
  const inv = await svc.invite(orgOf(req), { id: req.user!.id, role: req.org!.role }, req.body.email, req.body.role);
  await audit({ orgId: orgOf(req), actorId: req.user!.id, action: "invitation.created", entityType: "invitation", entityId: inv.id, metadata: { email: inv.email, role: inv.role } }, req);
  res.status(201).json({ data: inv });
}));

orgRouter.delete("/invitations/:id", requirePermission("members:invite"), validate({ params: uuidParam("id") }), asyncHandler(async (req, res) => {
  const i = await svc.revokeInvitation(orgOf(req), req.params.id);
  await audit({ orgId: orgOf(req), actorId: req.user!.id, action: "invitation.revoked", entityType: "invitation", entityId: i.id, metadata: { email: i.email } }, req);
  res.status(204).end();
}));

/** /api/v1/teams */
export const teamsRouter = Router();
const teamBody = z.object({ name: z.string().trim().min(2).max(60), description: z.string().max(300).optional() });
teamsRouter.get("/", asyncHandler(async (req, res) => { res.json({ data: await svc.listTeams(orgOf(req)) }); }));
teamsRouter.post("/", requirePermission("teams:manage"), validate({ body: teamBody }), asyncHandler(async (req, res) => {
  const t = await svc.createTeam(orgOf(req), req.body.name, req.body.description);
  await audit({ orgId: orgOf(req), actorId: req.user!.id, action: "team.created", entityType: "team", entityId: t.id, metadata: { name: t.name } }, req);
  res.status(201).json({ data: t });
}));
teamsRouter.patch("/:id", requirePermission("teams:manage"), validate({ params: uuidParam("id"), body: teamBody.partial() }), asyncHandler(async (req, res) => {
  res.json({ data: await svc.updateTeam(orgOf(req), req.params.id, req.body) });
}));
teamsRouter.delete("/:id", requirePermission("teams:manage"), validate({ params: uuidParam("id") }), asyncHandler(async (req, res) => {
  await svc.deleteTeam(orgOf(req), req.params.id);
  await audit({ orgId: orgOf(req), actorId: req.user!.id, action: "team.deleted", entityType: "team", entityId: req.params.id }, req);
  res.status(204).end();
}));
teamsRouter.post("/:id/members", requirePermission("teams:manage"), validate({ params: uuidParam("id"), body: z.object({ userId: z.string().uuid() }) }), asyncHandler(async (req, res) => {
  await svc.addTeamMember(orgOf(req), req.params.id, req.body.userId);
  res.status(204).end();
}));
teamsRouter.delete("/:id/members/:userId", requirePermission("teams:manage"), validate({ params: z.object({ id: z.string().uuid(), userId: z.string().uuid() }) }), asyncHandler(async (req, res) => {
  await svc.removeTeamMember(orgOf(req), req.params.id, req.params.userId);
  res.status(204).end();
}));
