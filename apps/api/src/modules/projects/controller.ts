import type { Request, Response } from "express";
import { env } from "../../config/env";
import { audit } from "../../lib/audit";
import { pageMeta } from "../../lib/http";
import { orgOf } from "../../middleware/auth";
import { projectRepo } from "./repository";
import * as svc from "./service";

const actor = (req: Request): svc.Actor => ({ id: req.user!.id, role: req.org!.role });

export const projectController = {
  async list(req: Request, res: Response) {
    const q = req.query as unknown as { page: number; pageSize: number; status?: string; search?: string };
    const { rows, total } = await svc.listProjects(orgOf(req), q);
    res.json({ data: rows, meta: pageMeta(q, total) });
  },
  async get(req: Request, res: Response) {
    res.json({ data: await svc.getProject(orgOf(req), req.params.id) });
  },
  async create(req: Request, res: Response) {
    const p = await svc.createProject(orgOf(req), actor(req), req.body);
    await audit({ orgId: orgOf(req), actorId: req.user!.id, action: "project.created", entityType: "project", entityId: p.id, metadata: { name: p.name, key: p.key } }, req);
    res.status(201).json({ data: p });
  },
  async update(req: Request, res: Response) {
    const { project, changes } = await svc.updateProject(orgOf(req), actor(req), req.params.id, req.body);
    await audit({ orgId: orgOf(req), actorId: req.user!.id, action: "project.updated", entityType: "project", entityId: project.id, metadata: { fields: Object.keys(changes) } }, req);
    res.json({ data: project });
  },
  async remove(req: Request, res: Response) {
    const p = await svc.deleteProject(orgOf(req), actor(req), req.params.id);
    await audit({ orgId: orgOf(req), actorId: req.user!.id, action: "project.deleted", entityType: "project", entityId: p.id, metadata: { name: p.name } }, req);
    res.status(204).end();
  },
  async addMember(req: Request, res: Response) {
    await svc.addMember(orgOf(req), actor(req), req.params.id, req.body.userId);
    await audit({ orgId: orgOf(req), actorId: req.user!.id, action: "project.member_added", entityType: "project", entityId: req.params.id, metadata: { userId: req.body.userId } }, req);
    res.status(204).end();
  },
  async removeMember(req: Request, res: Response) {
    await svc.removeMember(orgOf(req), actor(req), req.params.id, req.params.userId);
    await audit({ orgId: orgOf(req), actorId: req.user!.id, action: "project.member_removed", entityType: "project", entityId: req.params.id, metadata: { userId: req.params.userId } }, req);
    res.status(204).end();
  },
  async milestones(req: Request, res: Response) {
    await svc.getProjectOr404(orgOf(req), req.params.id);
    res.json({ data: await projectRepo.milestones(orgOf(req), req.params.id) });
  },
  async createMilestone(req: Request, res: Response) {
    res.status(201).json({ data: await svc.createMilestone(orgOf(req), actor(req), req.params.id, req.body) });
  },
  async updateMilestone(req: Request, res: Response) {
    res.json({ data: await svc.updateMilestone(orgOf(req), actor(req), req.params.id, req.body) });
  },
  async deleteMilestone(req: Request, res: Response) {
    await svc.deleteMilestone(orgOf(req), actor(req), req.params.id);
    res.status(204).end();
  },
  async activity(req: Request, res: Response) {
    await svc.getProjectOr404(orgOf(req), req.params.id);
    const q = req.query as unknown as { page: number; pageSize: number };
    const { rows, total } = await projectRepo.activity(orgOf(req), req.params.id, q.page, q.pageSize);
    res.json({ data: rows, meta: pageMeta(q, total) });
  },
  async comments(req: Request, res: Response) {
    await svc.getProjectOr404(orgOf(req), req.params.id);
    res.json({ data: await projectRepo.comments(orgOf(req), req.params.id) });
  },
  async addComment(req: Request, res: Response) {
    res.status(201).json({ data: await svc.addProjectComment(orgOf(req), req.user!.id, req.params.id, req.body.body) });
  },
  async calendar(req: Request, res: Response) {
    const ics = await svc.calendar(orgOf(req), env.APP_URL, req.params.id);
    res.type("text/calendar").setHeader("Content-Disposition", `attachment; filename="project-${req.params.id}.ics"`);
    res.send(ics);
  },
  async orgCalendar(req: Request, res: Response) {
    const ics = await svc.calendar(orgOf(req), env.APP_URL);
    res.type("text/calendar").setHeader("Content-Disposition", `attachment; filename="worksphere.ics"`);
    res.send(ics);
  },
};
