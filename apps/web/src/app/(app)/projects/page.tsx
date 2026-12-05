"use client";

import Link from "next/link";
import { useState } from "react";
import { FolderKanban, Plus, Search, Users } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { fmtDate, PROJECT_STATUSES } from "@/lib/format";
import { useProjects } from "@/lib/queries";
import { Badge, Button, EmptyState, ErrorState, Input, PageHeader, Pagination, Progress, Select, Skeleton, statusTone } from "@/components/ui";
import { ProjectForm } from "@/components/ProjectForm";

export default function ProjectsPage() {
  const { role } = useAuth();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const q = useProjects({ page, pageSize: 12, search: search || undefined, status: status || undefined });

  return (
    <>
      <PageHeader title="Projects" description="Plan work, track milestones and monitor delivery."
        actions={can(role, "project:create") && <Button icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>New project</Button>} />
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input aria-label="Search projects" placeholder="Search by name or key…" className="pl-9" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        </div>
        <Select aria-label="Filter by status" className="sm:w-48" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          {PROJECT_STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
        </Select>
      </div>
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-44" />)}</div>
      ) : q.data!.data.length === 0 ? (
        <div className="surface rounded-xl"><EmptyState icon={<FolderKanban className="size-5" />} title="No projects found" description={search || status ? "Try a different filter." : "Create your first project to get started."}
          action={can(role, "project:create") && <Button onClick={() => setOpen(true)}>New project</Button>} /></div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {q.data!.data.map((p) => (
              <Link key={p.id} href={`/projects/${p.id}`} className="surface group rounded-xl p-5 transition hover:-translate-y-0.5 hover:shadow-lg hover:shadow-brand-500/5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex size-10 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500 to-violet-500 text-xs font-bold text-white">{p.key.slice(0, 3)}</span>
                    <div>
                      <h2 className="font-semibold group-hover:text-brand-600">{p.name}</h2>
                      <p className="text-xs text-muted">{p.managerName ? `Managed by ${p.managerName}` : "No manager"}</p>
                    </div>
                  </div>
                  <Badge tone={statusTone(p.status)}>{p.status.replace("_", " ")}</Badge>
                </div>
                <p className="mt-3 line-clamp-2 min-h-10 text-sm text-muted">{p.description || "No description"}</p>
                <div className="mt-4 flex items-center justify-between text-xs text-muted"><span>{p.progress}% complete</span><span>{p.openTaskCount} open / {p.taskCount} tasks</span></div>
                <Progress value={p.progress} className="mt-1.5" />
                <div className="mt-3 flex items-center justify-between text-xs text-muted">
                  <span className="inline-flex items-center gap-1"><Users className="size-3.5" />{p.memberCount} members</span>
                  <span>Due {fmtDate(p.dueDate)}</span>
                </div>
              </Link>
            ))}
          </div>
          <div className="surface mt-4 rounded-xl"><Pagination meta={q.data!.meta} onPage={setPage} /></div>
        </>
      )}
      <ProjectForm open={open} onClose={() => setOpen(false)} />
    </>
  );
}
