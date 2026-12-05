/**
 * WorkSphere — PostgreSQL data model (system of record), defined with Drizzle ORM.
 * Every organization-owned table carries `org_id` (tenant ownership) and is indexed on it.
 * Migrations are generated into ./drizzle by `npm run db:generate`.
 */
import { sql } from "drizzle-orm";
import {
  pgTable, pgEnum, uuid, text, boolean, timestamp, integer, jsonb, doublePrecision,
  uniqueIndex, index, primaryKey, check,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => ts("created_at").notNull().defaultNow();
const updatedAt = () => ts("updated_at").notNull().defaultNow().$onUpdate(() => new Date());
const id = () => uuid("id").primaryKey().defaultRandom();

export const orgRole = pgEnum("org_role", ["OWNER", "PROJECT_MANAGER", "MEMBER", "AUDITOR"]);
export const invitationStatus = pgEnum("invitation_status", ["PENDING", "ACCEPTED", "REVOKED", "EXPIRED"]);
export const projectStatus = pgEnum("project_status", ["PLANNING", "ACTIVE", "ON_HOLD", "COMPLETED", "ARCHIVED"]);
export const milestoneStatus = pgEnum("milestone_status", ["OPEN", "COMPLETED"]);
export const taskStatus = pgEnum("task_status", ["TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED", "DONE"]);
export const taskPriority = pgEnum("task_priority", ["LOW", "MEDIUM", "HIGH", "URGENT"]);
export const workflowTrigger = pgEnum("workflow_trigger", [
  "TASK_CREATED", "TASK_STATUS_CHANGED", "TASK_COMPLETED", "TASK_OVERDUE", "MILESTONE_COMPLETED",
]);
export const workflowAction = pgEnum("workflow_action", [
  "NOTIFY_ASSIGNEE", "CREATE_REMINDER", "UPDATE_PROJECT_PROGRESS", "RECORD_ACTIVITY", "NOTIFY_PROJECT_MANAGER",
]);
export const jobStatus = pgEnum("job_status", ["PENDING", "COMPLETED", "FAILED", "DEAD"]);

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  isPlatformAdmin: boolean("is_platform_admin").notNull().default(false),
  lastLoginAt: ts("last_login_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const organizations = pgTable("organizations", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  plan: text("plan").notNull().default("FREE"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const memberships = pgTable("memberships", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: orgRole("role").notNull().default("MEMBER"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("memberships_org_user_uq").on(t.orgId, t.userId), index("memberships_user_idx").on(t.userId)]);

export const teams = pgTable("teams", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("teams_org_name_uq").on(t.orgId, t.name)]);

export const teamMembers = pgTable("team_members", {
  teamId: uuid("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  addedAt: ts("added_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.teamId, t.userId] }), index("team_members_org_idx").on(t.orgId)]);

export const invitations = pgTable("invitations", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  role: orgRole("role").notNull().default("MEMBER"),
  tokenHash: text("token_hash").notNull().unique(),
  status: invitationStatus("status").notNull().default("PENDING"),
  invitedById: uuid("invited_by_id").notNull().references(() => users.id),
  expiresAt: ts("expires_at").notNull(),
  acceptedAt: ts("accepted_at"),
  createdAt: createdAt(),
}, (t) => [index("invitations_org_status_idx").on(t.orgId, t.status), index("invitations_email_idx").on(t.email)]);

export const projects = pgTable("projects", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  key: text("key").notNull(),
  description: text("description"),
  status: projectStatus("status").notNull().default("PLANNING"),
  startDate: ts("start_date"),
  dueDate: ts("due_date"),
  managerId: uuid("manager_id").references(() => users.id, { onDelete: "set null" }),
  progress: integer("progress").notNull().default(0),
  taskCounter: integer("task_counter").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex("projects_org_key_uq").on(t.orgId, t.key),
  index("projects_org_status_idx").on(t.orgId, t.status),
  index("projects_org_due_idx").on(t.orgId, t.dueDate),
  check("projects_progress_range", sql`${t.progress} BETWEEN 0 AND 100`),
]);

export const projectMembers = pgTable("project_members", {
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  addedAt: ts("added_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.projectId, t.userId] }), index("project_members_org_user_idx").on(t.orgId, t.userId)]);

export const milestones = pgTable("milestones", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  dueDate: ts("due_date"),
  status: milestoneStatus("status").notNull().default("OPEN"),
  completedAt: ts("completed_at"),
  createdAt: createdAt(),
}, (t) => [index("milestones_org_project_idx").on(t.orgId, t.projectId)]);

export const tasks = pgTable("tasks", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  milestoneId: uuid("milestone_id").references(() => milestones.id, { onDelete: "set null" }),
  number: integer("number").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  status: taskStatus("status").notNull().default("TODO"),
  priority: taskPriority("priority").notNull().default("MEDIUM"),
  category: text("category"),
  labels: text("labels").array().notNull().default(sql`'{}'::text[]`),
  assigneeId: uuid("assignee_id").references(() => users.id, { onDelete: "set null" }),
  reporterId: uuid("reporter_id").notNull().references(() => users.id),
  dueDate: ts("due_date"),
  startedAt: ts("started_at"),
  completedAt: ts("completed_at"),
  position: doublePrecision("position").notNull().default(0),
  /** Optimistic concurrency control: incremented on every successful update. */
  version: integer("version").notNull().default(1),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex("tasks_project_number_uq").on(t.projectId, t.number),
  index("tasks_org_project_status_idx").on(t.orgId, t.projectId, t.status),
  index("tasks_org_assignee_status_idx").on(t.orgId, t.assigneeId, t.status),
  index("tasks_org_due_idx").on(t.orgId, t.dueDate),
  check("tasks_version_positive", sql`${t.version} >= 1`),
]);

export const subtasks = pgTable("subtasks", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  done: boolean("done").notNull().default(false),
  createdAt: createdAt(),
}, (t) => [index("subtasks_org_task_idx").on(t.orgId, t.taskId)]);

export const comments = pgTable("comments", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  taskId: uuid("task_id").references(() => tasks.id, { onDelete: "cascade" }),
  projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
  authorId: uuid("author_id").notNull().references(() => users.id),
  body: text("body").notNull(),
  createdAt: createdAt(),
}, (t) => [index("comments_org_task_idx").on(t.orgId, t.taskId), index("comments_org_project_idx").on(t.orgId, t.projectId)]);

export const attachments = pgTable("attachments", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  fileName: text("file_name").notNull(),
  mimeType: text("mime_type").notNull(),
  size: integer("size").notNull(),
  storageKey: text("storage_key").notNull().unique(),
  uploadedById: uuid("uploaded_by_id").notNull().references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("attachments_org_task_idx").on(t.orgId, t.taskId)]);

export const notifications = pgTable("notifications", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  title: text("title").notNull(),
  body: text("body"),
  link: text("link"),
  /** Deterministic key — a retried job can never create a second notification. */
  idempotencyKey: text("idempotency_key").notNull().unique(),
  readAt: ts("read_at"),
  createdAt: createdAt(),
}, (t) => [index("notifications_org_user_read_idx").on(t.orgId, t.userId, t.readAt)]);

export const workflowRules = pgTable("workflow_rules", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  trigger: workflowTrigger("trigger").notNull(),
  action: workflowAction("action").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  runCount: integer("run_count").notNull().default(0),
  lastRunAt: ts("last_run_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex("workflow_rules_org_trigger_action_uq").on(t.orgId, t.trigger, t.action),
  index("workflow_rules_org_trigger_idx").on(t.orgId, t.trigger, t.enabled),
]);

export const activityEvents = pgTable("activity_events", {
  id: id(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  projectId: uuid("project_id"),
  taskId: uuid("task_id"),
  actorId: uuid("actor_id"),
  type: text("type").notNull(),
  payload: jsonb("payload").notNull().default({}),
  createdAt: createdAt(),
}, (t) => [
  index("activity_org_created_idx").on(t.orgId, t.createdAt),
  index("activity_org_task_idx").on(t.orgId, t.taskId, t.createdAt),
  index("activity_org_project_idx").on(t.orgId, t.projectId, t.createdAt),
]);

export const auditLogs = pgTable("audit_logs", {
  id: id(),
  orgId: uuid("org_id").references(() => organizations.id, { onDelete: "cascade" }),
  actorId: uuid("actor_id"),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id"),
  metadata: jsonb("metadata").notNull().default({}),
  ip: text("ip"),
  requestId: text("request_id"),
  createdAt: createdAt(),
}, (t) => [
  index("audit_org_created_idx").on(t.orgId, t.createdAt),
  index("audit_actor_idx").on(t.actorId),
  index("audit_action_idx").on(t.action),
]);

export const refreshTokens = pgTable("refresh_tokens", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  familyId: uuid("family_id").notNull(),
  expiresAt: ts("expires_at").notNull(),
  revokedAt: ts("revoked_at"),
  replacedById: uuid("replaced_by_id"),
  userAgent: text("user_agent"),
  createdAt: createdAt(),
}, (t) => [index("refresh_tokens_user_idx").on(t.userId), index("refresh_tokens_family_idx").on(t.familyId)]);

/**
 * Transactional outbox + job ledger. Written in the same DB transaction as the business change,
 * so a Redis outage never loses a job — the sweeper re-enqueues PENDING rows once Redis is back.
 */
export const jobRecords = pgTable("job_records", {
  id: id(),
  orgId: uuid("org_id"),
  queue: text("queue").notNull(),
  name: text("name").notNull(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  payload: jsonb("payload").notNull(),
  status: jobStatus("status").notNull().default("PENDING"),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  enqueuedAt: ts("enqueued_at"),
  completedAt: ts("completed_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("job_records_status_idx").on(t.status, t.createdAt), index("job_records_org_idx").on(t.orgId)]);

export const webhookEvents = pgTable("webhook_events", {
  id: id(),
  provider: text("provider").notNull(),
  eventId: text("event_id").notNull(),
  type: text("type").notNull(),
  orgId: uuid("org_id"),
  payload: jsonb("payload").notNull(),
  status: text("status").notNull().default("RECEIVED"),
  error: text("error"),
  processedAt: ts("processed_at"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("webhook_events_provider_event_uq").on(t.provider, t.eventId), index("webhook_events_org_idx").on(t.orgId)]);

export type OrgRole = (typeof orgRole.enumValues)[number];
export type TaskStatus = (typeof taskStatus.enumValues)[number];
export type WorkflowTriggerT = (typeof workflowTrigger.enumValues)[number];
export type WorkflowActionT = (typeof workflowAction.enumValues)[number];
export type Task = typeof tasks.$inferSelect;
