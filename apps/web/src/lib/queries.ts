"use client";

import { useQuery } from "@tanstack/react-query";
import { api, type Page } from "./api";
import { useAuth } from "./auth";

export interface Member { userId: string; name: string; email: string; role: string; joinedAt: string; lastLoginAt: string | null }
export interface ProjectRow {
  id: string; name: string; key: string; description: string | null; status: string; startDate: string | null; dueDate: string | null; progress: number;
  managerId: string | null; managerName: string | null; taskCount: number; openTaskCount: number; memberCount: number; updatedAt: string;
}
export interface TaskRow {
  id: string; projectId: string; projectKey: string; projectName: string; number: number; title: string; status: string; priority: string;
  category: string | null; labels: string[]; assigneeId: string | null; assigneeName: string | null; dueDate: string | null; milestoneId: string | null;
  position: number; version: number; createdAt: string; updatedAt: string; completedAt: string | null; subtaskCount: number; subtaskDone: number; commentCount: number;
}
export interface TaskDetail extends TaskRow {
  description: string | null; reporterId: string; reporterName: string; startedAt: string | null; milestoneName: string | null; projectManagerId: string | null;
  subtasks: Array<{ id: string; title: string; done: boolean }>;
  attachments: Array<{ id: string; fileName: string; mimeType: string; size: number; createdAt: string; uploadedBy: string }>;
}
export interface Activity { id: string; type: string; payload: any; createdAt: string; actorName: string | null; taskId?: string | null; projectId?: string | null }

/** Query keys include the org id so tenant switches never reuse another org's cache. */
export function useOrgKey() {
  return useAuth().org?.id ?? "none";
}

export function useMembers() {
  const org = useOrgKey();
  return useQuery({ queryKey: ["members", org], queryFn: () => api<{ data: Member[] }>("/org/members").then((r) => r.data) });
}

export function useProjects(params: { page?: number; pageSize?: number; status?: string; search?: string } = {}) {
  const org = useOrgKey();
  return useQuery({ queryKey: ["projects", org, params], queryFn: () => api<Page<ProjectRow>>("/projects", { query: { pageSize: 50, ...params } }) });
}

export function useTasks(params: Record<string, string | number | undefined>) {
  const org = useOrgKey();
  return useQuery({ queryKey: ["tasks", org, params], queryFn: () => api<Page<TaskRow>>("/tasks", { query: params }) });
}
