"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Check, FileText, Paperclip, RefreshCw, Trash2, Upload } from "lucide-react";
import { api, ApiError, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { fmtDateTime, PRIORITIES, STATUSES, STATUS_LABEL, toInputDate } from "@/lib/format";
import { useOrgKey, type Activity, type TaskDetail } from "@/lib/queries";
import { ActivityFeed } from "@/components/ActivityFeed";
import { Avatar, Badge, Button, Card, ErrorState, Field, Input, PageHeader, Select, Skeleton, Tabs, Textarea, statusTone } from "@/components/ui";

type Editable = { title: string; description: string; status: string; priority: string; assigneeId: string; dueDate: string; milestoneId: string; labels: string; category: string };
const toEditable = (t: TaskDetail): Editable => ({
  title: t.title, description: t.description ?? "", status: t.status, priority: t.priority, assigneeId: t.assigneeId ?? "", dueDate: toInputDate(t.dueDate),
  milestoneId: t.milestoneId ?? "", labels: t.labels.join(", "), category: t.category ?? "",
});

export default function TaskDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { role } = useAuth();
  const org = useOrgKey();
  const qc = useQueryClient();
  const router = useRouter();
  const [tab, setTab] = useState<"comments" | "activity">("comments");
  const [form, setForm] = useState<Editable | null>(null);
  const [baseVersion, setBaseVersion] = useState<number | null>(null);
  const [baseForm, setBaseForm] = useState<Editable | null>(null);
  const [conflict, setConflict] = useState<null | { current: any; mine: Editable }>(null);
  const [reapplying, setReapplying] = useState(false);

  const t = useQuery({ queryKey: ["task", id, org], queryFn: () => api<{ data: TaskDetail }>(`/tasks/${id}`).then((r) => r.data) });
  const project = useQuery({ queryKey: ["project", t.data?.projectId, org], queryFn: () => api<{ data: any }>(`/projects/${t.data!.projectId}`).then((r) => r.data), enabled: !!t.data });
  const comments = useQuery({ queryKey: ["task", id, "comments", org], queryFn: () => api<{ data: any[] }>(`/tasks/${id}/comments`).then((r) => r.data) });
  const activity = useQuery({ queryKey: ["task", id, "activity", org], queryFn: () => api<{ data: Activity[] }>(`/tasks/${id}/activity`).then((r) => r.data), enabled: tab === "activity" });

  // Initialise the edit form once; later real-time refreshes do NOT clobber local unsaved edits.
  useEffect(() => { if (t.data && baseVersion === null) { setForm(toEditable(t.data)); setBaseForm(toEditable(t.data)); setBaseVersion(t.data.version); } }, [t.data, baseVersion]);

  const editable = can(role, "task:update");
  const dirty = !!(form && baseForm && JSON.stringify(form) !== JSON.stringify(baseForm));
  const remoteChanged = !!(t.data && baseVersion !== null && t.data.version !== baseVersion);

  const save = useMutation({
    mutationFn: (f: Editable) => api<{ data: any }>(`/tasks/${id}`, { method: "PATCH", body: {
      version: baseVersion, title: f.title, description: f.description || null, status: f.status, priority: f.priority, assigneeId: f.assigneeId || null,
      dueDate: f.dueDate || null, milestoneId: f.milestoneId || null, category: f.category || null, labels: f.labels.split(",").map((l) => l.trim()).filter(Boolean),
    } }),
    onSuccess: (r) => {
      toast.success("Task saved");
      setBaseVersion(r.data.version);
      setBaseForm(form);
      setConflict(null);
      qc.invalidateQueries({ queryKey: ["task", id] });
      qc.invalidateQueries({ queryKey: ["tasks"] });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === "STALE_UPDATE") setConflict({ current: e.details.current, mine: form! });
      else toast.error(errorMessage(e));
    },
  });

  const loadLatest = async () => {
    const fresh = await t.refetch();
    if (fresh.data) { setForm(toEditable(fresh.data)); setBaseForm(toEditable(fresh.data)); setBaseVersion(fresh.data.version); }
    setConflict(null);
  };
  const reapplyMine = async () => {
    setReapplying(true);
    try {
      const fresh = await t.refetch();
      if (!fresh.data || !conflict) {
        if (!fresh.data) toast.error("Could not load the latest task version. Please try again.");
        return;
      }
      setBaseVersion(fresh.data.version);
      setBaseForm(toEditable(fresh.data));
      setForm(conflict.mine);
      setConflict(null);
      toast.info("Your edits are on top of the latest version — review and save again.");
    } finally {
      setReapplying(false);
    }
  };

  const del = useMutation({
    mutationFn: () => api(`/tasks/${id}`, { method: "DELETE" }),
    onSuccess: () => { toast.success("Task deleted"); qc.invalidateQueries({ queryKey: ["tasks"] }); router.push(`/projects/${t.data?.projectId}`); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (t.error) return <ErrorState error={t.error} onRetry={() => t.refetch()} />;
  if (!t.data || !form) return <><Skeleton className="h-10 w-96" /><div className="mt-6 grid gap-4 lg:grid-cols-3"><Skeleton className="h-96 lg:col-span-2" /><Skeleton className="h-96" /></div></>;
  const task = t.data;
  const setF = (k: keyof Editable) => (e: { target: { value: string } }) => setForm((f) => ({ ...f!, [k]: e.target.value }));

  return (
    <>
      <PageHeader
        eyebrow={<span><Link href={`/projects/${task.projectId}`} className="hover:text-brand-600">{task.projectName}</Link> / <span className="font-mono">{task.projectKey}-{task.number}</span></span>}
        title={task.title}
        description={<span className="inline-flex items-center gap-2"><Badge tone={statusTone(task.status)}>{STATUS_LABEL[task.status]}</Badge> Reported by {task.reporterName} · v{task.version}</span>}
        actions={can(role, "task:delete") && <Button variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => confirm("Delete this task?") && del.mutate()}>Delete</Button>}
      />

      {conflict && (
        <div role="alert" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm dark:border-amber-800 dark:bg-amber-950/50">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-600" />
            <div className="flex-1">
              <p className="font-semibold">Someone else changed this task while you were editing (now v{conflict.current.version}).</p>
              <p className="mt-1 text-muted">Your changes were <strong>not</strong> saved, so nothing was overwritten. Latest values:
                {" "}status <strong>{STATUS_LABEL[conflict.current.status]}</strong>, priority <strong>{conflict.current.priority}</strong>, title “{conflict.current.title}”.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" icon={<RefreshCw className="size-3.5" />} onClick={loadLatest}>Discard mine & load latest</Button>
                <Button size="sm" loading={reapplying} disabled={reapplying} onClick={reapplyMine}>Keep my edits on top of latest</Button>
              </div>
            </div>
          </div>
        </div>
      )}
      {!conflict && remoteChanged && dirty && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-sm dark:border-sky-900 dark:bg-sky-950/40">
          <span>A teammate just updated this task (v{task.version}). Saving now will be rejected as stale.</span>
          <Button size="sm" variant="secondary" onClick={loadLatest}>Load latest</Button>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <div className="space-y-4 p-5">
              <Field label="Title" htmlFor="t-title"><Input id="t-title" value={form.title} onChange={setF("title")} disabled={!editable} /></Field>
              <Field label="Description" htmlFor="t-desc"><Textarea id="t-desc" rows={6} value={form.description} onChange={setF("description")} disabled={!editable} placeholder="Add more detail…" /></Field>
            </div>
          </Card>
          <Subtasks task={task} editable={editable} />
          <Attachments task={task} editable={editable} />
          <Card>
            <div className="px-5 pt-3"><Tabs value={tab} onChange={setTab} tabs={[{ id: "comments", label: "Comments", count: comments.data?.length }, { id: "activity", label: "Activity history" }]} /></div>
            <div className="p-5">
              {tab === "comments" ? <Comments taskId={id} comments={comments.data} canComment={can(role, "comment:create")} /> : activity.data ? <ActivityFeed items={activity.data} /> : <Skeleton className="h-40" />}
            </div>
          </Card>
        </div>

        <aside className="space-y-4">
          <Card title="Details">
            <div className="space-y-3 p-5">
              <Field label="Status" htmlFor="t-status"><Select id="t-status" value={form.status} onChange={setF("status")} disabled={!editable}>{STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</Select></Field>
              <Field label="Priority" htmlFor="t-pri"><Select id="t-pri" value={form.priority} onChange={setF("priority")} disabled={!editable}>{PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}</Select></Field>
              <Field label="Assignee" htmlFor="t-asg"><Select id="t-asg" value={form.assigneeId} onChange={setF("assigneeId")} disabled={!editable}><option value="">Unassigned</option>{project.data?.members.map((m: any) => <option key={m.userId} value={m.userId}>{m.name}</option>)}</Select></Field>
              <Field label="Due date" htmlFor="t-due"><Input id="t-due" type="date" value={form.dueDate} onChange={setF("dueDate")} disabled={!editable} /></Field>
              <Field label="Milestone" htmlFor="t-ms"><Select id="t-ms" value={form.milestoneId} onChange={setF("milestoneId")} disabled={!editable}><option value="">None</option>{project.data?.milestones.map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Field>
              <Field label="Labels" htmlFor="t-labels" hint="Comma separated"><Input id="t-labels" value={form.labels} onChange={setF("labels")} disabled={!editable} /></Field>
              <Field label="Category" htmlFor="t-cat"><Input id="t-cat" value={form.category} onChange={setF("category")} disabled={!editable} /></Field>
              {editable && <Button className="w-full" disabled={!dirty || !!conflict || reapplying} loading={save.isPending} icon={<Check className="size-4" />} onClick={() => save.mutate(form)}>Save changes</Button>}
            </div>
          </Card>
          <Card title="Timeline">
            <dl className="space-y-2 p-5 text-sm">
              {[["Created", task.createdAt], ["Started", task.startedAt], ["Completed", task.completedAt], ["Last updated", task.updatedAt]].map(([k, v]) => (
                <div key={k as string} className="flex justify-between gap-2"><dt className="text-muted">{k}</dt><dd>{fmtDateTime(v as string)}</dd></div>
              ))}
            </dl>
          </Card>
        </aside>
      </div>
    </>
  );
}

function Subtasks({ task, editable }: { task: TaskDetail; editable: boolean }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const inv = () => qc.invalidateQueries({ queryKey: ["task", task.id] });
  const add = useMutation({ mutationFn: () => api(`/tasks/${task.id}/subtasks`, { method: "POST", body: { title } }), onSuccess: () => { setTitle(""); inv(); }, onError: (e) => toast.error(errorMessage(e)) });
  const toggle = useMutation({ mutationFn: (s: { id: string; done: boolean }) => api(`/subtasks/${s.id}`, { method: "PATCH", body: { done: !s.done } }), onSuccess: inv });
  const remove = useMutation({ mutationFn: (sid: string) => api(`/subtasks/${sid}`, { method: "DELETE" }), onSuccess: inv });
  const done = task.subtasks.filter((s) => s.done).length;
  return (
    <Card title={`Subtasks (${done}/${task.subtasks.length})`}>
      <ul className="divide-y divide-[var(--border)]">
        {task.subtasks.map((s) => (
          <li key={s.id} className="flex items-center gap-3 px-5 py-2.5">
            <input type="checkbox" className="size-4 accent-brand-600" checked={s.done} disabled={!editable} onChange={() => toggle.mutate(s)} aria-label={`Mark ${s.title} ${s.done ? "not done" : "done"}`} />
            <span className={s.done ? "flex-1 text-sm text-muted line-through" : "flex-1 text-sm"}>{s.title}</span>
            {editable && <button onClick={() => remove.mutate(s.id)} className="text-muted hover:text-rose-600" aria-label={`Delete subtask ${s.title}`}><Trash2 className="size-3.5" /></button>}
          </li>
        ))}
      </ul>
      {editable && (
        <form className="flex gap-2 border-t border-base p-3" onSubmit={(e) => { e.preventDefault(); if (title.trim()) add.mutate(); }}>
          <Input aria-label="New subtask" placeholder="Add a subtask…" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Button type="submit" variant="secondary" loading={add.isPending} disabled={!title.trim()}>Add</Button>
        </form>
      )}
    </Card>
  );
}

function Attachments({ task, editable }: { task: TaskDetail; editable: boolean }) {
  const qc = useQueryClient();
  const upload = useMutation({
    mutationFn: (file: File) => { const fd = new FormData(); fd.append("file", file); return api(`/tasks/${task.id}/attachments`, { method: "POST", body: fd }); },
    onSuccess: () => { toast.success("File uploaded"); qc.invalidateQueries({ queryKey: ["task", task.id] }); }, onError: (e) => toast.error(errorMessage(e)),
  });
  const download = async (a: { id: string; fileName: string }) => {
    const res = await api<Response>(`/attachments/${a.id}/download`, { raw: true });
    if (!res.ok) return toast.error("Download failed");
    const url = URL.createObjectURL(await res.blob());
    const el = document.createElement("a"); el.href = url; el.download = a.fileName; el.click(); URL.revokeObjectURL(url);
  };
  return (
    <Card title="Attachments" action={editable && (
      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-base px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--surface-2)]">
        <Upload className="size-3.5" /> {upload.isPending ? "Uploading…" : "Upload"}
        <input type="file" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); e.target.value = ""; }} />
      </label>)}>
      {task.attachments.length === 0 ? <p className="px-5 py-4 text-sm text-muted"><Paperclip className="mr-1 inline size-4" />No files attached (max 10 MB; images, PDF, text, CSV, Office, ZIP).</p> : (
        <ul className="divide-y divide-[var(--border)]">
          {task.attachments.map((a) => (
            <li key={a.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
              <FileText className="size-4 text-muted" />
              <button onClick={() => download(a)} className="flex-1 truncate text-left font-medium hover:text-brand-600">{a.fileName}</button>
              <span className="text-xs text-muted">{(a.size / 1024).toFixed(1)} KB · {a.uploadedBy}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Comments({ taskId, comments, canComment }: { taskId: string; comments?: any[]; canComment: boolean }) {
  const qc = useQueryClient();
  const [body, setBody] = useState("");
  const post = useMutation({
    mutationFn: () => api(`/tasks/${taskId}/comments`, { method: "POST", body: { body } }),
    onSuccess: () => { setBody(""); qc.invalidateQueries({ queryKey: ["task", taskId] }); }, onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <div className="space-y-4">
      {!comments ? <Skeleton className="h-20" /> : comments.length === 0 ? <p className="text-sm text-muted">No comments yet.</p> : comments.map((c) => (
        <div key={c.id} className="flex gap-3"><Avatar name={c.authorName} size={28} /><div><div className="text-sm"><span className="font-medium">{c.authorName}</span> <span className="text-xs text-muted">{fmtDateTime(c.createdAt)}</span></div><p className="mt-0.5 whitespace-pre-wrap text-sm">{c.body}</p></div></div>
      ))}
      {canComment && (
        <form onSubmit={(e) => { e.preventDefault(); if (body.trim()) post.mutate(); }} className="space-y-2">
          <Textarea aria-label="Write a comment" rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a comment… the assignee is notified." />
          <div className="flex justify-end"><Button type="submit" size="sm" loading={post.isPending} disabled={!body.trim()}>Comment</Button></div>
        </form>
      )}
    </div>
  );
}
