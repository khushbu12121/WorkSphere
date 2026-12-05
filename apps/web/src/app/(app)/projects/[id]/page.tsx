"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarDays, CheckCircle2, Circle, Download, Flag, Pencil, Plus, Trash2, UserPlus } from "lucide-react";
import { api, errorMessage, type Page } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { fmtDate, fmtDateTime, STATUSES } from "@/lib/format";
import { useMembers, useOrgKey, useTasks, type Activity } from "@/lib/queries";
import { ActivityFeed } from "@/components/ActivityFeed";
import { ProjectForm } from "@/components/ProjectForm";
import { TaskBoard } from "@/components/TaskBoard";
import { TaskForm } from "@/components/TaskForm";
import { TaskTable } from "@/components/TaskTable";
import { Avatar, Badge, Button, Card, EmptyState, ErrorState, Field, Input, Modal, PageHeader, Pagination, Progress, Select, Skeleton, Tabs, Textarea, statusTone } from "@/components/ui";

type Tab = "board" | "list" | "milestones" | "activity" | "members" | "discussion";

export default function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { role, user } = useAuth();
  const org = useOrgKey();
  const qc = useQueryClient();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("board");
  const [taskOpen, setTaskOpen] = useState<null | (typeof STATUSES)[number]>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [sort, setSort] = useState("-updatedAt");
  const [actPage, setActPage] = useState(1);

  const p = useQuery({ queryKey: ["project", id, org], queryFn: () => api<{ data: any }>(`/projects/${id}`).then((r) => r.data) });
  const tasks = useTasks({ projectId: id, pageSize: 100, sort: tab === "list" ? sort : "position" });
  const activity = useQuery({ queryKey: ["project", id, "activity", actPage, org], queryFn: () => api<Page<Activity>>(`/projects/${id}/activity`, { query: { page: actPage, pageSize: 25 } }), enabled: tab === "activity" });
  const comments = useQuery({ queryKey: ["project", id, "comments", org], queryFn: () => api<{ data: any[] }>(`/projects/${id}/comments`).then((r) => r.data), enabled: tab === "discussion" });

  const canManage = role === "OWNER" || (role === "PROJECT_MANAGER" && p.data?.managerId === user?.id);
  const canTask = can(role, "task:create") && (role !== "MEMBER" || p.data?.members.some((m: any) => m.userId === user?.id));

  const del = useMutation({
    mutationFn: () => api(`/projects/${id}`, { method: "DELETE" }),
    onSuccess: () => { toast.success("Project deleted"); qc.invalidateQueries({ queryKey: ["projects"] }); router.push("/projects"); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const exportIcs = async () => {
    const res = await api<Response>(`/projects/${id}/calendar.ics`, { raw: true });
    const blob = await res.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${p.data?.key ?? "project"}.ics`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (p.error) return <ErrorState error={p.error} onRetry={() => p.refetch()} />;
  if (!p.data) return <><Skeleton className="h-10 w-72" /><Skeleton className="mt-4 h-24" /><Skeleton className="mt-4 h-96" /></>;
  const proj = p.data;

  return (
    <>
      <PageHeader
        eyebrow={<Link href="/projects" className="hover:text-brand-600">Projects</Link>}
        title={proj.name}
        description={<span className="inline-flex flex-wrap items-center gap-2"><Badge tone="indigo">{proj.key}</Badge><Badge tone={statusTone(proj.status)}>{proj.status.replace("_", " ")}</Badge>
          <span>{fmtDate(proj.startDate)} → {fmtDate(proj.dueDate)}</span>{proj.manager && <span>· PM {proj.manager.name}</span>}</span>}
        actions={<>
          <Button variant="secondary" icon={<Download className="size-4" />} onClick={exportIcs}>Calendar (.ics)</Button>
          {canManage && <Button variant="secondary" icon={<Pencil className="size-4" />} onClick={() => setEditOpen(true)}>Edit</Button>}
          {canManage && <Button variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => confirm(`Delete project “${proj.name}” and all its tasks?`) && del.mutate()}>Delete</Button>}
          {canTask && <Button icon={<Plus className="size-4" />} onClick={() => setTaskOpen("TODO")}>New task</Button>}
        </>}
      />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="surface rounded-xl p-4 lg:col-span-2">
          <div className="flex justify-between text-xs text-muted"><span>Progress</span><span className="tabular-nums">{proj.progress}%</span></div>
          <Progress value={proj.progress} className="mt-2 h-2" />
          {proj.description && <p className="mt-3 line-clamp-2 text-sm text-muted">{proj.description}</p>}
        </div>
        {[["To do", (proj.taskCounts.TODO ?? 0)], ["In progress", (proj.taskCounts.IN_PROGRESS ?? 0) + (proj.taskCounts.IN_REVIEW ?? 0)], ["Done", proj.taskCounts.DONE ?? 0]].map(([l, n]) => (
          <div key={l as string} className="surface rounded-xl p-4"><div className="text-xs text-muted">{l}</div><div className="mt-1 text-2xl font-semibold tabular-nums">{n}</div></div>
        ))}
      </div>

      <Tabs<Tab> value={tab} onChange={setTab} tabs={[
        { id: "board", label: "Board" }, { id: "list", label: "List", count: tasks.data?.meta.total }, { id: "milestones", label: "Milestones", count: proj.milestones.length },
        { id: "activity", label: "Activity" }, { id: "members", label: "Members", count: proj.members.length }, { id: "discussion", label: "Discussion" },
      ]} />

      <div className="mt-4">
        {tab === "board" && (tasks.isLoading ? <Skeleton className="h-96" /> : tasks.error ? <ErrorState error={tasks.error} /> :
          <TaskBoard tasks={tasks.data!.data} canEdit={!!canTask} onAdd={(s) => setTaskOpen(s)} />)}
        {tab === "list" && <Card>{tasks.isLoading ? <Skeleton className="m-4 h-64" /> : tasks.data!.data.length ? <TaskTable tasks={tasks.data!.data} sort={sort} onSort={setSort} showProject={false} /> : <EmptyState title="No tasks yet" />}</Card>}
        {tab === "milestones" && <Milestones projectId={id} milestones={proj.milestones} canManage={canManage} />}
        {tab === "activity" && <Card><div className="p-5">{activity.data ? <ActivityFeed items={activity.data.data} showTaskLinks /> : <Skeleton className="h-60" />}</div><Pagination meta={activity.data?.meta} onPage={setActPage} /></Card>}
        {tab === "members" && <Members projectId={id} project={proj} canManage={canManage} />}
        {tab === "discussion" && <Discussion projectId={id} comments={comments.data} canComment={can(role, "comment:create")} />}
      </div>

      <TaskForm open={!!taskOpen} onClose={() => setTaskOpen(null)} projectId={id} defaultStatus={taskOpen ?? "TODO"} />
      <ProjectForm open={editOpen} onClose={() => setEditOpen(false)} project={proj} />
    </>
  );
}

function Milestones({ projectId, milestones, canManage }: { projectId: string; milestones: any[]; canManage: boolean }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [due, setDue] = useState("");
  const inv = () => qc.invalidateQueries({ queryKey: ["project", projectId] });
  const create = useMutation({
    mutationFn: () => api(`/projects/${projectId}/milestones`, { method: "POST", body: { name, dueDate: due || undefined } }),
    onSuccess: () => { toast.success("Milestone added"); setOpen(false); setName(""); setDue(""); inv(); }, onError: (e) => toast.error(errorMessage(e)),
  });
  const toggle = useMutation({
    mutationFn: (m: any) => api(`/milestones/${m.id}`, { method: "PATCH", body: { status: m.status === "COMPLETED" ? "OPEN" : "COMPLETED" } }),
    onSuccess: (_r, m) => { toast.success(m.status === "COMPLETED" ? "Milestone reopened" : "Milestone completed — project manager notified"); inv(); }, onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Card title="Milestones" action={canManage && <Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setOpen(true)}>Add milestone</Button>}>
      {milestones.length === 0 ? <EmptyState icon={<Flag className="size-5" />} title="No milestones" /> : (
        <ul className="divide-y divide-[var(--border)]">
          {milestones.map((m) => {
            const pct = m.taskCount ? Math.round((m.doneCount / m.taskCount) * 100) : 0;
            return (
              <li key={m.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
                <button disabled={!canManage} onClick={() => toggle.mutate(m)} aria-label={m.status === "COMPLETED" ? `Reopen ${m.name}` : `Complete ${m.name}`} className="text-muted disabled:cursor-default">
                  {m.status === "COMPLETED" ? <CheckCircle2 className="size-5 text-emerald-500" /> : <Circle className="size-5" />}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{m.name}</div>
                  <div className="text-xs text-muted"><CalendarDays className="mr-1 inline size-3" />Due {fmtDate(m.dueDate)}{m.completedAt && ` · completed ${fmtDateTime(m.completedAt)}`}</div>
                </div>
                <div className="w-full sm:w-56"><div className="mb-1 flex justify-between text-xs text-muted"><span>{m.doneCount}/{m.taskCount} tasks</span><span>{pct}%</span></div><Progress value={pct} /></div>
              </li>
            );
          })}
        </ul>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Add milestone" footer={<Button loading={create.isPending} disabled={name.trim().length < 2} onClick={() => create.mutate()}>Add</Button>}>
        <div className="space-y-4">
          <Field label="Name" htmlFor="ms-name"><Input id="ms-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Due date" htmlFor="ms-due"><Input id="ms-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        </div>
      </Modal>
    </Card>
  );
}

function Members({ projectId, project, canManage }: { projectId: string; project: any; canManage: boolean }) {
  const qc = useQueryClient();
  const all = useMembers();
  const [userId, setUserId] = useState("");
  const add = useMutation({
    mutationFn: () => api(`/projects/${projectId}/members`, { method: "POST", body: { userId } }),
    onSuccess: () => { toast.success("Member added"); setUserId(""); qc.invalidateQueries({ queryKey: ["project", projectId] }); }, onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (uid: string) => api(`/projects/${projectId}/members/${uid}`, { method: "DELETE" }),
    onSuccess: () => { toast.success("Member removed"); qc.invalidateQueries({ queryKey: ["project", projectId] }); }, onError: (e) => toast.error(errorMessage(e)),
  });
  const candidates = all.data?.filter((m) => !project.members.some((pm: any) => pm.userId === m.userId) && m.role !== "AUDITOR") ?? [];
  return (
    <Card title="Project members" action={canManage && (
      <div className="flex gap-2">
        <Select aria-label="Select member to add" className="h-8 w-48 text-xs" value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="">Add a teammate…</option>{candidates.map((c) => <option key={c.userId} value={c.userId}>{c.name}</option>)}
        </Select>
        <Button size="sm" disabled={!userId} loading={add.isPending} icon={<UserPlus className="size-3.5" />} onClick={() => add.mutate()}>Add</Button>
      </div>)}>
      <ul className="divide-y divide-[var(--border)]">
        {project.members.map((m: any) => (
          <li key={m.userId} className="flex items-center gap-3 px-5 py-3">
            <Avatar name={m.name} size={32} />
            <div className="flex-1"><div className="text-sm font-medium">{m.name} {m.userId === project.managerId && <Badge tone="indigo" className="ml-1">Project manager</Badge>}</div><div className="text-xs text-muted">{m.email}</div></div>
            {canManage && m.userId !== project.managerId && <Button size="sm" variant="ghost" onClick={() => remove.mutate(m.userId)}>Remove</Button>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Discussion({ projectId, comments, canComment }: { projectId: string; comments?: any[]; canComment: boolean }) {
  const qc = useQueryClient();
  const [body, setBody] = useState("");
  const post = useMutation({
    mutationFn: () => api(`/projects/${projectId}/comments`, { method: "POST", body: { body } }),
    onSuccess: () => { setBody(""); qc.invalidateQueries({ queryKey: ["project", projectId, "comments"] }); }, onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Card title="Project discussion">
      <div className="space-y-4 p-5">
        {!comments ? <Skeleton className="h-24" /> : comments.length === 0 ? <p className="text-sm text-muted">No comments yet.</p> : comments.map((c) => (
          <div key={c.id} className="flex gap-3"><Avatar name={c.authorName} size={28} /><div><div className="text-sm"><span className="font-medium">{c.authorName}</span> <span className="text-xs text-muted">{fmtDateTime(c.createdAt)}</span></div><p className="mt-0.5 whitespace-pre-wrap text-sm">{c.body}</p></div></div>
        ))}
        {canComment && (
          <form onSubmit={(e) => { e.preventDefault(); if (body.trim()) post.mutate(); }} className="space-y-2 border-t border-base pt-4">
            <Textarea aria-label="Write a comment" placeholder="Share an update with the team…" value={body} onChange={(e) => setBody(e.target.value)} rows={3} />
            <div className="flex justify-end"><Button type="submit" size="sm" loading={post.isPending} disabled={!body.trim()}>Post comment</Button></div>
          </form>
        )}
      </div>
    </Card>
  );
}
