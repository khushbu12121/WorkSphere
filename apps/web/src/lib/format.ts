export const fmtDate = (d?: string | Date | null) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");
export const fmtDateTime = (d?: string | Date | null) => (d ? new Date(d).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
export const toInputDate = (d?: string | Date | null) => {
  if (!d) return "";
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};

export function timeAgo(d: string | Date) {
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  return days < 30 ? `${days}d ago` : fmtDate(d);
}

export const isOverdue = (due?: string | null, status?: string) => !!due && status !== "DONE" && new Date(due) < new Date();
export const initials = (name?: string | null) => (name ?? "?").split(/\s+/).map((p) => p[0]).join("").slice(0, 2).toUpperCase();

export const STATUS_LABEL: Record<string, string> = { TODO: "To do", IN_PROGRESS: "In progress", IN_REVIEW: "In review", BLOCKED: "Blocked", DONE: "Done" };
export const STATUSES = ["TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED", "DONE"] as const;
export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export const PROJECT_STATUSES = ["PLANNING", "ACTIVE", "ON_HOLD", "COMPLETED", "ARCHIVED"] as const;

export function describeActivity(type: string, payload: any): string {
  switch (type) {
    case "task.created": return `created task “${payload?.title ?? ""}”`;
    case "task.updated": {
      const ch = payload?.changes ?? {};
      const parts = Object.entries(ch).map(([k, v]: [string, any]) =>
        k === "status" ? `status ${STATUS_LABEL[v.from] ?? v.from} → ${STATUS_LABEL[v.to] ?? v.to}` : k === "description" ? "description" : k === "assigneeId" ? "assignee" : `${k}${typeof v?.to === "string" && v.to.length < 40 ? ` → ${v.to}` : ""}`);
      return `updated ${parts.join(", ") || "task"}`;
    }
    case "task.deleted": return `deleted task “${payload?.title ?? ""}”`;
    case "task.commented": return `commented: “${payload?.excerpt ?? ""}”`;
    case "subtask.created": return `added subtask “${payload?.title}”`;
    case "subtask.completed": return `completed subtask “${payload?.title}”`;
    case "subtask.reopened": return `reopened subtask “${payload?.title}”`;
    case "attachment.added": return `attached ${payload?.fileName}`;
    case "attachment.removed": return `removed attachment ${payload?.fileName}`;
    case "project.created": return `created project “${payload?.name}”`;
    case "project.updated": return `updated project (${Object.keys(payload?.changes ?? {}).join(", ")})`;
    case "project.commented": return "commented on the project";
    case "project.member_added": return "added a project member";
    case "project.member_removed": return "removed a project member";
    case "milestone.created": return `created milestone “${payload?.name}”`;
    case "milestone.completed": return `completed milestone “${payload?.name}”`;
    case "workflow.status_changed": return `workflow: status ${STATUS_LABEL[payload?.from] ?? payload?.from} → ${STATUS_LABEL[payload?.to] ?? payload?.to}`;
    default: return type.replace(/[._]/g, " ");
  }
}
