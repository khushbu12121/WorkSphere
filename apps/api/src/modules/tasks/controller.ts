import type { Request, Response } from "express";
import { audit } from "../../lib/audit";
import { badRequest } from "../../lib/errors";
import { pageMeta } from "../../lib/http";
import { orgOf } from "../../middleware/auth";
import { storage } from "../../integrations/storage";
import { taskRepo, type TaskFilters } from "./repository";
import * as svc from "./service";

const actor = (req: Request): svc.Actor => ({ id: req.user!.id, role: req.org!.role });

export const taskController = {
  async list(req: Request, res: Response) {
    const q = req.query as unknown as TaskFilters;
    const { rows, total } = await svc.listTasks(orgOf(req), req.user!.id, q);
    res.json({ data: rows, meta: pageMeta(q, total) });
  },
  async get(req: Request, res: Response) {
    const t = await svc.getTask(orgOf(req), req.params.id);
    res.setHeader("ETag", `"${t.version}"`);
    res.json({ data: t });
  },
  async create(req: Request, res: Response) {
    const t = await svc.createTask(orgOf(req), actor(req), req.body);
    await audit({ orgId: orgOf(req), actorId: req.user!.id, action: "task.created", entityType: "task", entityId: t.id, metadata: { projectId: t.projectId, title: t.title } }, req);
    res.status(201).json({ data: t });
  },
  async update(req: Request, res: Response) {
    // Accept the version from If-Match as an alternative to the body field.
    const ifMatch = req.header("if-match")?.replace(/"/g, "");
    if (req.body.version === undefined && ifMatch) req.body.version = Number(ifMatch);
    if (!Number.isInteger(req.body.version)) throw badRequest("version is required");
    const { task, changes } = await svc.updateTask(orgOf(req), actor(req), req.params.id, req.body);
    if (Object.keys(changes).length) {
      await audit({ orgId: orgOf(req), actorId: req.user!.id, action: "task.updated", entityType: "task", entityId: task.id, metadata: { fields: Object.keys(changes), version: task.version } }, req);
    }
    res.setHeader("ETag", `"${task.version}"`);
    res.json({ data: task });
  },
  async remove(req: Request, res: Response) {
    const t = await svc.deleteTask(orgOf(req), actor(req), req.params.id);
    await audit({ orgId: orgOf(req), actorId: req.user!.id, action: "task.deleted", entityType: "task", entityId: t.id, metadata: { title: t.title } }, req);
    res.status(204).end();
  },
  async activity(req: Request, res: Response) {
    await svc.getTaskOr404(orgOf(req), req.params.id);
    res.json({ data: await taskRepo.activity(orgOf(req), req.params.id) });
  },
  async comments(req: Request, res: Response) {
    await svc.getTaskOr404(orgOf(req), req.params.id);
    res.json({ data: await taskRepo.comments(orgOf(req), req.params.id) });
  },
  async addComment(req: Request, res: Response) {
    res.status(201).json({ data: await svc.addComment(orgOf(req), actor(req), req.params.id, req.body.body) });
  },
  async addSubtask(req: Request, res: Response) {
    res.status(201).json({ data: await svc.addSubtask(orgOf(req), actor(req), req.params.id, req.body.title) });
  },
  async updateSubtask(req: Request, res: Response) {
    res.json({ data: await svc.updateSubtask(orgOf(req), actor(req), req.params.id, req.body) });
  },
  async deleteSubtask(req: Request, res: Response) {
    await svc.deleteSubtask(orgOf(req), actor(req), req.params.id);
    res.status(204).end();
  },
  async upload(req: Request, res: Response) {
    if (!req.file) throw badRequest("file is required (multipart field 'file')");
    const a = await svc.addAttachment(orgOf(req), actor(req), req.params.id, req.file);
    await audit({ orgId: orgOf(req), actorId: req.user!.id, action: "attachment.uploaded", entityType: "attachment", entityId: a.id, metadata: { taskId: a.taskId, fileName: a.fileName, size: a.size } }, req);
    res.status(201).json({ data: { id: a.id, fileName: a.fileName, mimeType: a.mimeType, size: a.size, createdAt: a.createdAt } });
  },
  async download(req: Request, res: Response) {
    const a = await svc.getAttachment(orgOf(req), req.params.id);
    const stream = await storage.get(a.storageKey);
    res.setHeader("Content-Type", a.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${a.fileName}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    stream.on("error", () => { if (!res.headersSent) res.status(404).end(); else res.end(); });
    stream.pipe(res);
  },
  async deleteAttachment(req: Request, res: Response) {
    await svc.deleteAttachment(orgOf(req), actor(req), req.params.id);
    await audit({ orgId: orgOf(req), actorId: req.user!.id, action: "attachment.deleted", entityType: "attachment", entityId: req.params.id }, req);
    res.status(204).end();
  },
};
