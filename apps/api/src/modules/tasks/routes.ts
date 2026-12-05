import { Router } from "express";
import multer from "multer";
import { asyncHandler } from "../../lib/http";
import { requirePermission } from "../../middleware/auth";
import { validate } from "../../middleware/common";
import { taskController as c } from "./controller";
import * as s from "./schemas";

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
const idp = { params: s.idParams };

export const tasksRouter = Router();
tasksRouter.get("/", validate({ query: s.listTasksQuery }), asyncHandler(c.list));
tasksRouter.post("/", requirePermission("task:create"), validate({ body: s.createTaskSchema }), asyncHandler(c.create));
tasksRouter.get("/:id", validate(idp), asyncHandler(c.get));
tasksRouter.patch("/:id", requirePermission("task:update"), validate({ ...idp, body: s.updateTaskSchema.partial({ version: true }) }), asyncHandler(c.update));
tasksRouter.delete("/:id", requirePermission("task:delete"), validate(idp), asyncHandler(c.remove));
tasksRouter.get("/:id/activity", validate(idp), asyncHandler(c.activity));
tasksRouter.get("/:id/comments", validate(idp), asyncHandler(c.comments));
tasksRouter.post("/:id/comments", requirePermission("comment:create"), validate({ ...idp, body: s.commentSchema }), asyncHandler(c.addComment));
tasksRouter.post("/:id/subtasks", requirePermission("task:update"), validate({ ...idp, body: s.subtaskSchema }), asyncHandler(c.addSubtask));
tasksRouter.post("/:id/attachments", requirePermission("task:update"), validate(idp), upload.single("file"), asyncHandler(c.upload));

export const subtasksRouter = Router();
subtasksRouter.patch("/:id", requirePermission("task:update"), validate({ ...idp, body: s.updateSubtaskSchema }), asyncHandler(c.updateSubtask));
subtasksRouter.delete("/:id", requirePermission("task:update"), validate(idp), asyncHandler(c.deleteSubtask));

export const attachmentsRouter = Router();
attachmentsRouter.get("/:id/download", validate(idp), asyncHandler(c.download));
attachmentsRouter.delete("/:id", requirePermission("task:update"), validate(idp), asyncHandler(c.deleteAttachment));
