import { Router } from "express";
import { z } from "zod";
import { asyncHandler, paginationSchema } from "../../lib/http";
import { requirePermission } from "../../middleware/auth";
import { validate } from "../../middleware/common";
import { projectController as c } from "./controller";
import * as s from "./schemas";

export const projectsRouter = Router();
const idp = { params: s.projectIdParams };

projectsRouter.get("/", validate({ query: s.listProjectsQuery }), asyncHandler(c.list));
projectsRouter.post("/", requirePermission("project:create"), validate({ body: s.createProjectSchema }), asyncHandler(c.create));
projectsRouter.get("/:id", validate(idp), asyncHandler(c.get));
projectsRouter.patch("/:id", requirePermission("project:update"), validate({ ...idp, body: s.updateProjectSchema }), asyncHandler(c.update));
projectsRouter.delete("/:id", requirePermission("project:update"), validate(idp), asyncHandler(c.remove));
projectsRouter.post("/:id/members", requirePermission("project:update"), validate({ ...idp, body: z.object({ userId: z.string().uuid() }) }), asyncHandler(c.addMember));
projectsRouter.delete("/:id/members/:userId", requirePermission("project:update"), validate({ params: z.object({ id: z.string().uuid(), userId: z.string().uuid() }) }), asyncHandler(c.removeMember));
projectsRouter.get("/:id/milestones", validate(idp), asyncHandler(c.milestones));
projectsRouter.post("/:id/milestones", requirePermission("project:update"), validate({ ...idp, body: s.milestoneSchema }), asyncHandler(c.createMilestone));
projectsRouter.get("/:id/activity", validate({ ...idp, query: paginationSchema }), asyncHandler(c.activity));
projectsRouter.get("/:id/comments", validate(idp), asyncHandler(c.comments));
projectsRouter.post("/:id/comments", requirePermission("comment:create"), validate({ ...idp, body: s.commentSchema }), asyncHandler(c.addComment));
projectsRouter.get("/:id/calendar.ics", validate(idp), asyncHandler(c.calendar));

export const milestonesRouter = Router();
milestonesRouter.patch("/:id", requirePermission("project:update"), validate({ ...idp, body: s.updateMilestoneSchema }), asyncHandler(c.updateMilestone));
milestonesRouter.delete("/:id", requirePermission("project:update"), validate(idp), asyncHandler(c.deleteMilestone));

export const calendarRouter = Router();
calendarRouter.get("/export.ics", asyncHandler(c.orgCalendar));
