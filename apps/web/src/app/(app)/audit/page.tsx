"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, ShieldCheck } from "lucide-react";
import { api, type Page } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { fmtDateTime } from "@/lib/format";
import { useOrgKey } from "@/lib/queries";
import { Badge, Button, Card, EmptyState, ErrorState, Input, PageHeader, Pagination, Select, Skeleton } from "@/components/ui";

interface Log { id: string; action: string; entityType: string; entityId: string | null; metadata: Record<string, unknown>; ip: string | null; requestId: string | null; createdAt: string; actorName: string | null; actorEmail: string | null }
const tone = (a: string) => (a.startsWith("auth.login_failed") ? "red" : a.startsWith("auth") ? "gray" : a.includes("role") || a.includes("member") || a.includes("chaos") ? "amber" : a.includes("deleted") || a.includes("revoked") ? "red" : a.includes("created") ? "green" : "blue");

export default function AuditPage() {
  const { role } = useAuth();
  const org = useOrgKey();
  const [f, setF] = useState({ action: "", entityType: "", from: "", to: "" });
  const [page, setPage] = useState(1);
  const actions = useQuery({ queryKey: ["audit-actions", org], queryFn: () => api<{ data: string[] }>("/audit-logs/actions").then((r) => r.data), enabled: can(role, "audit:read") });
  const q = useQuery({ queryKey: ["audit", org, f, page], queryFn: () => api<Page<Log>>("/audit-logs", { query: { ...f, page, pageSize: 25 } }), enabled: can(role, "audit:read") });

  if (!can(role, "audit:read")) return <EmptyState title="Audit log is restricted" description="Only owners and auditors can view the audit trail." />;

  const exportCsv = async () => {
    const res = await api<Response>("/audit-logs/export.csv", { raw: true, query: f });
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a"); a.href = url; a.download = "audit-log.csv"; a.click(); URL.revokeObjectURL(url);
  };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setF((x) => ({ ...x, [k]: e.target.value })); setPage(1); };

  return (
    <>
      <PageHeader title="Audit log" description={<span className="inline-flex items-center gap-1.5"><ShieldCheck className="size-4 text-emerald-500" /> Append-only, read-only record of security-relevant actions.</span>}
        actions={<Button variant="secondary" icon={<Download className="size-4" />} onClick={exportCsv}>Export CSV</Button>} />
      <div className="mb-4 grid gap-2 sm:grid-cols-4">
        <Select aria-label="Action" value={f.action} onChange={set("action")}><option value="">All actions</option>{actions.data?.map((a) => <option key={a} value={a}>{a}</option>)}</Select>
        <Select aria-label="Entity type" value={f.entityType} onChange={set("entityType")}><option value="">All entities</option>{["organization", "membership", "invitation", "project", "task", "attachment", "workflow_rule", "team", "user", "job"].map((e) => <option key={e} value={e}>{e}</option>)}</Select>
        <Input aria-label="From date" type="date" value={f.from} onChange={set("from")} />
        <Input aria-label="To date" type="date" value={f.to} onChange={set("to")} />
      </div>
      <Card>
        {q.error ? <ErrorState error={q.error} /> : !q.data ? <Skeleton className="m-4 h-80" /> : q.data.data.length === 0 ? <EmptyState title="No audit events match" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="border-b border-base text-xs text-muted"><tr>{["Time", "Actor", "Action", "Entity", "Details", "Request"].map((h) => <th key={h} scope="col" className="px-4 py-2.5 text-left font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-[var(--border)]">
                {q.data.data.map((l) => (
                  <tr key={l.id} className="align-top">
                    <td className="whitespace-nowrap px-4 py-2.5 text-muted">{fmtDateTime(l.createdAt)}</td>
                    <td className="px-4 py-2.5">{l.actorName ?? <span className="text-muted">system</span>}<div className="text-[11px] text-muted">{l.actorEmail}</div></td>
                    <td className="px-4 py-2.5"><Badge tone={tone(l.action)}>{l.action}</Badge></td>
                    <td className="px-4 py-2.5 text-muted">{l.entityType}<div className="font-mono text-[10px]">{l.entityId?.slice(0, 8)}</div></td>
                    <td className="max-w-xs px-4 py-2.5"><code className="break-all text-[11px] text-muted">{JSON.stringify(l.metadata)}</code></td>
                    <td className="px-4 py-2.5 font-mono text-[10px] text-muted">{l.requestId?.slice(0, 8) ?? "—"}<div>{l.ip}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination meta={q.data?.meta} onPage={setPage} />
      </Card>
    </>
  );
}
