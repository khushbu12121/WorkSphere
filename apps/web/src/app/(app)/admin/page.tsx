"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Building2, Database, Mail, RefreshCw, RotateCcw, Server, Zap } from "lucide-react";
import { api, errorMessage, type Page } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { Badge, Button, Card, cx, EmptyState, ErrorState, Input, PageHeader, Pagination, Select, Skeleton, Tabs } from "@/components/ui";

interface Job { id: string; queue: string; name: string; idempotencyKey: string; status: string; attempts: number; lastError: string | null; createdAt: string; completedAt: string | null }
const jobTone = (s: string) => ({ COMPLETED: "green", PENDING: "amber", FAILED: "amber", DEAD: "red" }[s] ?? "gray");

export default function AdminPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"orgs" | "jobs" | "drills">("orgs");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const stats = useQuery({ queryKey: ["admin", "stats"], queryFn: () => api<{ data: any }>("/admin/stats").then((r) => r.data), enabled: !!user?.isPlatformAdmin });
  const orgs = useQuery({ queryKey: ["admin", "orgs"], queryFn: () => api<{ data: any[] }>("/admin/organizations").then((r) => r.data), enabled: !!user?.isPlatformAdmin });
  const jobs = useQuery({ queryKey: ["admin", "jobs", status, page], queryFn: () => api<Page<Job>>("/admin/jobs", { query: { status, page, pageSize: 20 } }), enabled: !!user?.isPlatformAdmin && tab === "jobs", refetchInterval: tab === "jobs" ? 5000 : false });
  const chaos = useQuery({ queryKey: ["admin", "chaos"], queryFn: () => api<{ data: any }>("/admin/chaos").then((r) => r.data), enabled: !!user?.isPlatformAdmin && tab === "drills" });
  const retry = useMutation({ mutationFn: (id: string) => api<{ data: any }>(`/admin/jobs/${id}/retry`, { method: "POST" }), onSuccess: (r) => { toast.success(`Job re-dispatched → ${r.data.status}`); qc.invalidateQueries({ queryKey: ["admin"] }); }, onError: (e) => toast.error(errorMessage(e)) });
  const sweep = useMutation({ mutationFn: () => api<{ data: any }>("/admin/jobs/sweep", { method: "POST" }), onSuccess: (r) => { toast.success(`Re-dispatched ${r.data.redispatched} pending jobs`); qc.invalidateQueries({ queryKey: ["admin"] }); } });
  const setChaos = useMutation({ mutationFn: (body: object) => api<{ data: any }>("/admin/chaos", { method: "POST", body }), onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "chaos"] }), onError: (e) => toast.error(errorMessage(e)) });
  const [latency, setLatency] = useState("12000");

  if (!user?.isPlatformAdmin) return <EmptyState title="Platform administrators only" />;
  return (
    <>
      <PageHeader title="Platform administration" description="Tenants, background job ledger and incident drills." />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {!stats.data ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />) : [
          ["Organizations", stats.data.organizations, Building2], ["Users", stats.data.users, Server], ["Tasks", stats.data.tasks, Database],
          ["Dead-lettered jobs", stats.data.jobs.DEAD ?? 0, Mail],
        ].map(([l, n, I]: any) => <div key={l} className="surface rounded-xl p-4"><div className="flex items-center gap-2 text-xs text-muted"><I className="size-4" />{l}</div><div className="mt-1 text-2xl font-semibold">{n}</div></div>)}
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "orgs", label: "Organizations" }, { id: "jobs", label: "Background jobs" }, { id: "drills", label: "Incident drills" }]} />
      <div className="mt-4">
        {tab === "orgs" && <Card>{!orgs.data ? <Skeleton className="m-4 h-40" /> : (
          <table className="w-full text-sm"><thead className="border-b border-base text-xs text-muted"><tr>{["Organization", "Plan", "Members", "Projects", "Tasks", "Created"].map((h) => <th key={h} scope="col" className="px-5 py-2.5 text-left font-medium">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-[var(--border)]">{orgs.data.map((o) => (
              <tr key={o.id}><td className="px-5 py-3 font-medium">{o.name}<div className="text-xs text-muted">{o.slug}</div></td><td className="px-5 py-3"><Badge tone="indigo">{o.plan}</Badge></td>
                <td className="px-5 py-3">{o.members}</td><td className="px-5 py-3">{o.projects}</td><td className="px-5 py-3">{o.tasks}</td><td className="px-5 py-3 text-muted">{fmtDateTime(o.createdAt)}</td></tr>))}
            </tbody></table>)}</Card>}
        {tab === "jobs" && (
          <Card title="Job ledger" description="Transactional outbox: every job is recorded before it reaches Redis. DEAD = exhausted retries (dead-letter)."
            action={<div className="flex gap-2"><Select aria-label="Job status" className="h-8 w-36 text-xs" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All</option>{["PENDING", "COMPLETED", "FAILED", "DEAD"].map((s) => <option key={s}>{s}</option>)}</Select>
              <Button size="sm" variant="secondary" icon={<RefreshCw className="size-3.5" />} loading={sweep.isPending} onClick={() => sweep.mutate()}>Sweep outbox</Button></div>}>
            {jobs.error ? <ErrorState error={jobs.error} /> : !jobs.data ? <Skeleton className="m-4 h-60" /> : jobs.data.data.length === 0 ? <EmptyState title="No jobs" /> : (
              <div className="overflow-x-auto"><table className="w-full min-w-[820px] text-sm"><thead className="border-b border-base text-xs text-muted"><tr>{["Queue", "Idempotency key", "Status", "Attempts", "Last error", "Created", ""].map((h) => <th key={h} scope="col" className="px-4 py-2.5 text-left font-medium">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-[var(--border)]">{jobs.data.data.map((j) => (
                  <tr key={j.id}><td className="px-4 py-2.5">{j.queue}<div className="text-[11px] text-muted">{j.name}</div></td><td className="max-w-[260px] truncate px-4 py-2.5 font-mono text-[11px]" title={j.idempotencyKey}>{j.idempotencyKey}</td>
                    <td className="px-4 py-2.5"><Badge tone={jobTone(j.status)}>{j.status}</Badge></td><td className="px-4 py-2.5 tabular-nums">{j.attempts}</td>
                    <td className="max-w-[220px] truncate px-4 py-2.5 text-xs text-rose-600" title={j.lastError ?? ""}>{j.lastError}</td><td className="px-4 py-2.5 text-xs text-muted">{fmtDateTime(j.createdAt)}</td>
                    <td className="px-4 py-2.5">{(j.status === "DEAD" || j.status === "FAILED") && <Button size="sm" variant="secondary" icon={<RotateCcw className="size-3.5" />} onClick={() => retry.mutate(j.id)}>Retry</Button>}</td></tr>))}
                </tbody></table></div>)}
            <Pagination meta={jobs.data?.meta} onPage={setPage} />
          </Card>
        )}
        {tab === "drills" && (
          <Card title={<span className="inline-flex items-center gap-2"><Zap className="size-4 text-amber-500" /> Fault injection</span>} description="Only active when the API runs with CHAOS_ENABLED=true (never in production). Every change is audited.">
            {!chaos.data ? <Skeleton className="m-4 h-40" /> : !chaos.data.enabled ? <p className="p-5 text-sm text-muted">Chaos drills are disabled in this environment.</p> : (
              <div className="grid gap-4 p-5 md:grid-cols-3">
                <div className={cx("rounded-xl border p-4", chaos.data.dbLatencyMs > 0 ? "border-amber-400" : "border-base")}>
                  <div className="font-medium">Database latency</div><p className="mt-1 text-xs text-muted">Adds delay before every query. Requests exceeding the timeout return 503 instead of hanging.</p>
                  <div className="mt-3 flex gap-2"><Input aria-label="Latency in ms" value={latency} onChange={(e) => setLatency(e.target.value)} className="h-8 text-xs" />
                    <Button size="sm" onClick={() => setChaos.mutate({ dbLatencyMs: Number(latency) || 0 })}>Apply</Button></div>
                  <p className="mt-2 text-xs">Current: <strong>{chaos.data.dbLatencyMs} ms</strong></p>
                </div>
                <div className={cx("rounded-xl border p-4", chaos.data.redisDown ? "border-amber-400" : "border-base")}>
                  <div className="font-medium">Redis outage</div><p className="mt-1 text-xs text-muted">Enqueueing fails; jobs stay PENDING in the outbox and the sweeper delivers them after recovery.</p>
                  <Button size="sm" className="mt-3" variant={chaos.data.redisDown ? "danger" : "secondary"} onClick={() => setChaos.mutate({ redisDown: !chaos.data.redisDown })}>{chaos.data.redisDown ? "Restore Redis" : "Simulate outage"}</Button>
                </div>
                <div className={cx("rounded-xl border p-4", chaos.data.emailFailure ? "border-amber-400" : "border-base")}>
                  <div className="font-medium">Email provider failure</div><p className="mt-1 text-xs text-muted">Email jobs fail, retry with backoff, then dead-letter. Retry them from the job ledger after recovery.</p>
                  <Button size="sm" className="mt-3" variant={chaos.data.emailFailure ? "danger" : "secondary"} onClick={() => setChaos.mutate({ emailFailure: !chaos.data.emailFailure })}>{chaos.data.emailFailure ? "Restore email" : "Simulate failure"}</Button>
                </div>
                <div className="md:col-span-3"><Button variant="ghost" onClick={() => setChaos.mutate({ reset: true })}>Reset all drills</Button></div>
              </div>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
