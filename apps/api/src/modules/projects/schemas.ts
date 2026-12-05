import { z } from "zod";
import { projectStatus } from "../../db/schema";
import { paginationSchema } from "../../lib/http";

const date = z.coerce.date();
export const projectIdParams = z.object({ id: z.string().uuid() });

export const createProjectSchema = z.object({
  name: z.string().trim().min(2).max(120),
  key: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9]{1,9}$/, "Key must be 2–10 uppercase letters/digits"),
  description: z.string().max(5000).optional(),
  status: z.enum(projectStatus.enumValues).default("PLANNING"),
  startDate: date.optional(),
  dueDate: date.optional(),
  managerId: z.string().uuid().optional(),
  memberIds: z.array(z.string().uuid()).max(200).default([]),
}).refine((v) => !v.startDate || !v.dueDate || v.dueDate >= v.startDate, { message: "dueDate must be on or after startDate", path: ["dueDate"] });

export const updateProjectSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().max(5000).nullable().optional(),
  status: z.enum(projectStatus.enumValues).optional(),
  startDate: date.nullable().optional(),
  dueDate: date.nullable().optional(),
  managerId: z.string().uuid().nullable().optional(),
});

export const listProjectsQuery = paginationSchema.extend({
  status: z.enum(projectStatus.enumValues).optional(),
  search: z.string().max(100).optional(),
});

export const milestoneSchema = z.object({ name: z.string().trim().min(2).max(120), dueDate: date.optional() });
export const updateMilestoneSchema = z.object({ name: z.string().trim().min(2).max(120).optional(), dueDate: date.nullable().optional(), status: z.enum(["OPEN", "COMPLETED"]).optional() });
export const commentSchema = z.object({ body: z.string().trim().min(1).max(5000) });
