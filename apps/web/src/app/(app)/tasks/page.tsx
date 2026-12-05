"use client";

import { useState } from "react";
import { KanbanSquare, List, Plus, Search } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { PRIORITIES, STATUSES, STATUS_LABEL } from "@/lib/format";
import { useMembers, useProjects, useTasks } from "@/lib/queries";
import { TaskBoard } from "@/components/TaskBoard";
import { TaskForm } from "@/components/TaskForm";
import { TaskTable } from "@/components/TaskTable";
import { Button, Card, cx, EmptyState, ErrorState, Input, PageHeader, Pagination, Select, Skeleton } from "@/components/ui";

export default function TasksPage() {
  const { role } = useAuth();
  const [view, setView] = useState<"list" | "board">("list");
  const [f, setF] = useState({ search: "", status: "", priority: "", assigneeId: role === "MEMBER" ? "me" : "", projectId: "", label: "", overdue: "" });
  const [sort, setSort] = useState("-updatedAt");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const members = useMembers();
  const projects = useProjects({ pageSize: 100 });
  const q = useTasks({ ...f, sort, page: view === "board" ? 1 : page, pageSize: view === "board" ? 100 : 25 });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setF((x) => ({ ...x, [k]: e.target.value })); setPage(1); };

  return (
    <>
      <PageHeader title="Tasks" description="Search, filter and sort work across every project."
        actions={<>
          <div className="flex rounded-lg border border-base p-0.5" role="group" aria-label="View">
            <button onClick={() => setView("list")} aria-pressed={view === "list"} className={cx("rounded-md px-2.5 py-1.5 text-sm", view === "list" ? "bg-[var(--surface-2)] font-medium" : "text-muted")}><List className="inline size-4" /> List</button>
            <button onClick={() => setView("board")} aria-pressed={view === "board"} className={cx("rounded-md px-2.5 py-1.5 text-sm", view === "board" ? "bg-[var(--surface-2)] font-medium" : "text-muted")}><KanbanSquare className="inline size-4" /> Board</button>
          </div>
          {can(role, "task:create") && <Button icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>New task</Button>}
        </>} />
      <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-7">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input aria-label="Search tasks" placeholder="Search title or description…" className="pl-9" value={f.search} onChange={set("search")} />
        </div>
        <Select aria-label="Project" value={f.projectId} onChange={set("projectId")}><option value="">All projects</option>{projects.data?.data.map((p) => <option key={p.id} value={p.id}>{p.key} · {p.name}</option>)}</Select>
        <Select aria-label="Status" value={f.status} onChange={set("status")}><option value="">Any status</option>{STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</Select>
        <Select aria-label="Priority" value={f.priority} onChange={set("priority")}><option value="">Any priority</option>{PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}</Select>
        <Select aria-label="Assignee" value={f.assigneeId} onChange={set("assigneeId")}><option value="">Anyone</option><option value="me">Assigned to me</option><option value="unassigned">Unassigned</option>{members.data?.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}</Select>
        <Select aria-label="Due" value={f.overdue} onChange={set("overdue")}><option value="">Any due date</option><option value="true">Overdue only</option></Select>
      </div>
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <Skeleton className="h-96" /> :
        view === "board" ? <TaskBoard tasks={q.data!.data} canEdit={can(role, "task:update")} /> : (
          <Card>
            {q.data!.data.length === 0 ? <EmptyState title="No tasks match these filters" description="Try clearing a filter." /> : <TaskTable tasks={q.data!.data} sort={sort} onSort={setSort} />}
            <Pagination meta={q.data!.meta} onPage={setPage} />
          </Card>
        )}
      <TaskForm open={open} onClose={() => setOpen(false)} />
    </>
  );
}
