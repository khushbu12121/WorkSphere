import { z } from "zod";
import { taskPriority, taskStatus } from "../../db/schema";
import { paginationSchema } from "../../lib/http";

const label = z.string().trim().min(1).max(30);
export const idParams = z.object({ id: z.string().uuid() });

export const createTaskSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().trim().min(2).max(200),
  description: z.string().max(10000).optional(),
  status: z.enum(taskStatus.enumValues).default("TODO"),
  priority: z.enum(taskPriority.enumValues).default("MEDIUM"),
  assigneeId: z.string().uuid().nullable().optional(),
  milestoneId: z.string().uuid().nullable().optional(),
  dueDate: z.coerce.date().nullable().optional(),
  labels: z.array(label).max(10).default([]),
  category: z.string().trim().max(40).nullable().optional(),
});

/** `version` is mandatory: the client must prove which revision it edited (optimistic concurrency). */
export const updateTaskSchema = z.object({
  version: z.number().int().min(1),
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().max(10000).nullable().optional(),
  status: z.enum(taskStatus.enumValues).optional(),
  priority: z.enum(taskPriority.enumValues).optional(),
  assigneeId: z.string().uuid().nullable().optional(),
  milestoneId: z.string().uuid().nullable().optional(),
  dueDate: z.coerce.date().nullable().optional(),
  labels: z.array(label).max(10).optional(),
  category: z.string().trim().max(40).nullable().optional(),
  position: z.number().optional(),
});

export const listTasksQuery = paginationSchema.extend({
  projectId: z.string().uuid().optional(),
  status: z.enum(taskStatus.enumValues).optional(),
  priority: z.enum(taskPriority.enumValues).optional(),
  assigneeId: z.union([z.string().uuid(), z.literal("me"), z.literal("unassigned")]).optional(),
  label: z.string().max(30).optional(),
  search: z.string().max(100).optional(),
  overdue: z.enum(["true", "false"]).optional(),
  sort: z.enum(["dueDate", "-dueDate", "priority", "-priority", "createdAt", "-createdAt", "updatedAt", "-updatedAt", "position"]).default("-updatedAt"),
});

export const subtaskSchema = z.object({ title: z.string().trim().min(1).max(200) });
export const updateSubtaskSchema = z.object({ title: z.string().trim().min(1).max(200).optional(), done: z.boolean().optional() });
export const commentSchema = z.object({ body: z.string().trim().min(1).max(5000) });
