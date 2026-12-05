"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { api, errorMessage } from "@/lib/api";
import { PROJECT_STATUSES, toInputDate } from "@/lib/format";
import { useMembers } from "@/lib/queries";
import { Button, Field, Input, Modal, Select, Textarea } from "@/components/ui";

const schema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(120),
  key: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9]{1,9}$/, "2–10 letters/digits, starting with a letter"),
  description: z.string().max(5000).optional(),
  status: z.enum(PROJECT_STATUSES),
  startDate: z.string().optional(),
  dueDate: z.string().optional(),
  managerId: z.string().optional(),
}).refine((v) => !v.startDate || !v.dueDate || v.dueDate >= v.startDate, { message: "Due date must be after start date", path: ["dueDate"] });
type V = z.infer<typeof schema>;

export function ProjectForm({ open, onClose, project }: { open: boolean; onClose: () => void; project?: any }) {
  const qc = useQueryClient();
  const router = useRouter();
  const members = useMembers();
  const editing = !!project;
  const { register, handleSubmit, reset, formState: { errors } } = useForm<V>({ resolver: zodResolver(schema) });
  useEffect(() => {
    if (open) reset(project
      ? { name: project.name, key: project.key, description: project.description ?? "", status: project.status, startDate: toInputDate(project.startDate), dueDate: toInputDate(project.dueDate), managerId: project.managerId ?? "" }
      : { name: "", key: "", description: "", status: "ACTIVE", startDate: toInputDate(new Date()), dueDate: "", managerId: "" });
  }, [open, project, reset]);

  const m = useMutation({
    mutationFn: (v: V) => editing
      ? api(`/projects/${project.id}`, { method: "PATCH", body: { name: v.name, description: v.description || null, status: v.status, startDate: v.startDate || null, dueDate: v.dueDate || null, managerId: v.managerId || null } })
      : api<{ data: { id: string } }>("/projects", { method: "POST", body: { ...v, description: v.description || undefined, startDate: v.startDate || undefined, dueDate: v.dueDate || undefined, managerId: v.managerId || undefined } }),
    onSuccess: (r: any) => {
      toast.success(editing ? "Project updated" : "Project created");
      qc.invalidateQueries({ queryKey: ["projects"] });
      qc.invalidateQueries({ queryKey: ["project"] });
      onClose();
      if (!editing && r?.data?.id) router.push(`/projects/${r.data.id}`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const managers = members.data?.filter((m) => m.role === "OWNER" || m.role === "PROJECT_MANAGER") ?? [];
  return (
    <Modal open={open} onClose={onClose} title={editing ? "Edit project" : "New project"} wide
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button form="project-form" type="submit" loading={m.isPending}>{editing ? "Save changes" : "Create project"}</Button></>}>
      <form id="project-form" onSubmit={handleSubmit((v) => m.mutate(v))} noValidate className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor="pf-name" error={errors.name?.message}><Input id="pf-name" aria-invalid={!!errors.name} {...register("name")} /></Field>
        <Field label="Key" htmlFor="pf-key" error={errors.key?.message} hint="Used as the task prefix, e.g. WEB-12"><Input id="pf-key" disabled={editing} className="uppercase" aria-invalid={!!errors.key} {...register("key")} /></Field>
        <div className="sm:col-span-2"><Field label="Description" htmlFor="pf-desc"><Textarea id="pf-desc" rows={3} {...register("description")} /></Field></div>
        <Field label="Status" htmlFor="pf-status"><Select id="pf-status" {...register("status")}>{PROJECT_STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</Select></Field>
        <Field label="Project manager" htmlFor="pf-pm" hint={editing ? undefined : "Defaults to you"}>
          <Select id="pf-pm" {...register("managerId")}><option value="">{editing ? "No manager" : "Me"}</option>{managers.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}</Select>
        </Field>
        <Field label="Start date" htmlFor="pf-start"><Input id="pf-start" type="date" {...register("startDate")} /></Field>
        <Field label="Due date" htmlFor="pf-due" error={errors.dueDate?.message}><Input id="pf-due" type="date" aria-invalid={!!errors.dueDate} {...register("dueDate")} /></Field>
      </form>
    </Modal>
  );
}
