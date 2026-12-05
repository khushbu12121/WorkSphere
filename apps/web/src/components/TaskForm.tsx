"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";
import { PRIORITIES, STATUSES, STATUS_LABEL } from "@/lib/format";
import { useOrgKey, useProjects } from "@/lib/queries";
import { Button, Field, Input, Modal, Select, Textarea } from "@/components/ui";

export const taskSchema = z.object({
  projectId: z.string().uuid("Choose a project"),
  title: z.string().trim().min(2, "Title must be at least 2 characters").max(200),
  description: z.string().max(10000).optional(),
  status: z.enum(STATUSES),
  priority: z.enum(PRIORITIES),
  assigneeId: z.string().optional(),
  milestoneId: z.string().optional(),
  dueDate: z.string().optional(),
  labels: z.string().optional(),
  category: z.string().max(40).optional(),
});
export type TaskFormValues = z.infer<typeof taskSchema>;

export function toTaskPayload(v: TaskFormValues) {
  return {
    projectId: v.projectId, title: v.title, description: v.description || undefined, status: v.status, priority: v.priority,
    assigneeId: v.assigneeId || null, milestoneId: v.milestoneId || null, dueDate: v.dueDate || null, category: v.category || null,
    labels: (v.labels ?? "").split(",").map((l) => l.trim()).filter(Boolean),
  };
}

export function TaskForm({ open, onClose, projectId, defaultStatus = "TODO" }: { open: boolean; onClose: () => void; projectId?: string; defaultStatus?: (typeof STATUSES)[number] }) {
  const qc = useQueryClient();
  const org = useOrgKey();
  const projects = useProjects({ pageSize: 100 });
  const { register, handleSubmit, watch, reset, formState: { errors } } = useForm<TaskFormValues>({
    resolver: zodResolver(taskSchema), defaultValues: { projectId: projectId ?? "", status: defaultStatus, priority: "MEDIUM" },
  });
  useEffect(() => { if (open) reset({ projectId: projectId ?? "", status: defaultStatus, priority: "MEDIUM", title: "", description: "", labels: "" }); }, [open, projectId, defaultStatus, reset]);
  const pid = watch("projectId");
  const detail = useQuery({ queryKey: ["project", pid, org], queryFn: () => api<{ data: any }>(`/projects/${pid}`).then((r) => r.data), enabled: !!pid && /^[0-9a-f-]{36}$/.test(pid) });

  const m = useMutation({
    mutationFn: (v: TaskFormValues) => api("/tasks", { method: "POST", body: toTaskPayload(v) }),
    onSuccess: () => {
      toast.success("Task created");
      qc.invalidateQueries({ queryKey: ["tasks"] });
      qc.invalidateQueries({ queryKey: ["project"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Modal open={open} onClose={onClose} title="New task" wide
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button form="task-form" type="submit" loading={m.isPending}>Create task</Button></>}>
      <form id="task-form" onSubmit={handleSubmit((v) => m.mutate(v))} noValidate className="grid gap-4 sm:grid-cols-2">
        {!projectId && (
          <div className="sm:col-span-2">
            <Field label="Project" htmlFor="tf-project" error={errors.projectId?.message}>
              <Select id="tf-project" aria-invalid={!!errors.projectId} {...register("projectId")}>
                <option value="">Select a project…</option>
                {projects.data?.data.map((p) => <option key={p.id} value={p.id}>{p.key} · {p.name}</option>)}
              </Select>
            </Field>
          </div>
        )}
        <div className="sm:col-span-2">
          <Field label="Title" htmlFor="tf-title" error={errors.title?.message}><Input id="tf-title" aria-invalid={!!errors.title} {...register("title")} placeholder="e.g. Build the checkout page" /></Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Description" htmlFor="tf-desc"><Textarea id="tf-desc" rows={3} {...register("description")} /></Field>
        </div>
        <Field label="Status" htmlFor="tf-status"><Select id="tf-status" {...register("status")}>{STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</Select></Field>
        <Field label="Priority" htmlFor="tf-priority"><Select id="tf-priority" {...register("priority")}>{PRIORITIES.map((p) => <option key={p} value={p}>{p[0] + p.slice(1).toLowerCase()}</option>)}</Select></Field>
        <Field label="Assignee" htmlFor="tf-assignee" hint="Project members only">
          <Select id="tf-assignee" {...register("assigneeId")}><option value="">Unassigned</option>{detail.data?.members.map((m: any) => <option key={m.userId} value={m.userId}>{m.name}</option>)}</Select>
        </Field>
        <Field label="Due date" htmlFor="tf-due"><Input id="tf-due" type="date" {...register("dueDate")} /></Field>
        <Field label="Milestone" htmlFor="tf-ms">
          <Select id="tf-ms" {...register("milestoneId")}><option value="">None</option>{detail.data?.milestones.map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
        </Field>
        <Field label="Category" htmlFor="tf-cat"><Input id="tf-cat" placeholder="Feature, Bug…" {...register("category")} /></Field>
        <div className="sm:col-span-2"><Field label="Labels" htmlFor="tf-labels" hint="Comma separated"><Input id="tf-labels" placeholder="frontend, ux" {...register("labels")} /></Field></div>
      </form>
    </Modal>
  );
}
