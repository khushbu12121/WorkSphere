import { and, asc, eq } from "drizzle-orm";
import { db, type DbOrTx } from "../../db/client";
import { workflowRules } from "../../db/schema";
import type { WorkflowActionT, WorkflowTriggerT } from "../../db/schema";
import { notFound } from "../../lib/errors";

export const DEFAULT_RULES: Array<{ name: string; description: string; trigger: WorkflowTriggerT; action: WorkflowActionT }> = [
  { name: "Notify assignee on new task", description: "When a task is created, notify the assigned user.", trigger: "TASK_CREATED", action: "NOTIFY_ASSIGNEE" },
  { name: "Overdue reminder", description: "When a task becomes overdue, create a reminder for the assignee.", trigger: "TASK_OVERDUE", action: "CREATE_REMINDER" },
  { name: "Update project progress", description: "When a task is completed, recalculate project progress.", trigger: "TASK_COMPLETED", action: "UPDATE_PROJECT_PROGRESS" },
  { name: "Record status changes", description: "When task status changes, record an activity entry.", trigger: "TASK_STATUS_CHANGED", action: "RECORD_ACTIVITY" },
  { name: "Milestone completed → notify PM", description: "When a milestone is completed, notify the project manager.", trigger: "MILESTONE_COMPLETED", action: "NOTIFY_PROJECT_MANAGER" },
  { name: "Notify assignee on status change", description: "When task status changes, notify the assignee (if someone else changed it).", trigger: "TASK_STATUS_CHANGED", action: "NOTIFY_ASSIGNEE" },
];

export async function seedDefaultWorkflowRules(tx: DbOrTx, orgId: string) {
  await tx.insert(workflowRules).values(DEFAULT_RULES.map((r) => ({ ...r, orgId }))).onConflictDoNothing();
}

export const listRules = (orgId: string) =>
  db.select().from(workflowRules).where(eq(workflowRules.orgId, orgId)).orderBy(asc(workflowRules.trigger), asc(workflowRules.name));

export async function setRuleEnabled(orgId: string, id: string, enabled: boolean) {
  const [r] = await db.update(workflowRules).set({ enabled }).where(and(eq(workflowRules.id, id), eq(workflowRules.orgId, orgId))).returning();
  if (!r) throw notFound("Workflow rule");
  return r;
}

export async function createRule(orgId: string, input: { name: string; description?: string; trigger: WorkflowTriggerT; action: WorkflowActionT }) {
  const [r] = await db.insert(workflowRules).values({ ...input, orgId }).returning();
  return r;
}
