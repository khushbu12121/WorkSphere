"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, Clock, Gauge, Target, TrendingUp, Users } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { useOrgKey } from "@/lib/queries";
import { Badge, Card, cx, ErrorState, PageHeader, Progress, Select, Skeleton } from "@/components/ui";

const tooltipStyle = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12, color: "var(--text)" };
const hours = (h?: number | null) => (h == null ? "—" : h >= 48 ? `${(h / 24).toFixed(1)} d` : `${h.toFixed(1)} h`);
const HEALTH: Record<string, { tone: string; label: string }> = { on_track: { tone: "green", label: "On track" }, at_risk: { tone: "amber", label: "At risk" }, off_track: { tone: "red", label: "Off track" } };

function Kpi({ icon: Icon, label, value, hint }: { icon: typeof Clock; label: string; value: string; hint?: string }) {
  return (
    <div className="surface rounded-xl p-4">
      <div className="flex items-center gap-2 text-xs font-medium text-muted"><Icon className="size-4 text-brand-500" />{label}</div>
      <div className="mt-2 text-2xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="text-xs text-muted">{hint}</div>}
    </div>
  );
}

export default function AnalyticsPage() {
  const org = useOrgKey();
  const [days, setDays] = useState(56);
  const prod = useQuery({ queryKey: ["analytics", "productivity", org, days], queryFn: () => api<{ data: any }>("/analytics/productivity", { query: { days } }).then((r) => r.data) });
  const health = useQuery({ queryKey: ["analytics", "projects", org], queryFn: () => api<{ data: any }>("/analytics/projects").then((r) => r.data) });
  const work = useQuery({ queryKey: ["analytics", "workload", org], queryFn: () => api<{ data: any }>("/analytics/workload").then((r) => r.data) });

  const err = prod.error ?? health.error ?? work.error;
  return (
    <>
      <PageHeader title="Analytics" description="Project health, workload, cycle time and delivery — computed by the WorkSphere analytics service (FastAPI)."
        actions={<Select aria-label="Time window" className="w-40" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={28}>Last 4 weeks</option><option value={56}>Last 8 weeks</option><option value={91}>Last 13 weeks</option><option value={182}>Last 6 months</option>
        </Select>} />
      {err && <div className="mb-4"><ErrorState error={err} onRetry={() => { prod.refetch(); health.refetch(); work.refetch(); }} /></div>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {!prod.data ? Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-24" />) : <>
          <Kpi icon={TrendingUp} label="Throughput" value={`${prod.data.throughput_per_week}/wk`} hint={`${prod.data.completed_in_window} completed`} />
          <Kpi icon={Clock} label="Median cycle time" value={hours(prod.data.cycle_time_hours.median)} hint={`p90 ${hours(prod.data.cycle_time_hours.p90)}`} />
          <Kpi icon={Activity} label="Median lead time" value={hours(prod.data.lead_time_hours.median)} hint="created → done" />
          <Kpi icon={Target} label="On-time delivery" value={prod.data.delivery.on_time_rate == null ? "—" : `${prod.data.delivery.on_time_rate}%`} hint={`${prod.data.delivery.late} late`} />
          <Kpi icon={Gauge} label="Completion rate" value={`${prod.data.completion_rate ?? 0}%`} hint={`${prod.data.summary.total_tasks} tasks`} />
        </>}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Weekly productivity" description="Completed vs created per week">
          <div className="h-72 px-2 py-3">
            {!prod.data ? <Skeleton className="h-full" /> : (
              <ResponsiveContainer>
                <ComposedChart data={prod.data.weekly} margin={{ left: -16, right: 12, top: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="week" tickFormatter={(w) => fmtDate(w).replace(/, \d{4}/, "")} tick={{ fontSize: 11, fill: "var(--muted)" }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "var(--muted)" }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--surface-2)" }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="completed" name="Completed" fill="#6366f1" radius={[4, 4, 0, 0]} />
                  <Line dataKey="created" name="Created" stroke="#f59e0b" strokeWidth={2} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
        <Card title="Team workload" description="Open, blocked and overdue work per person">
          <div className="h-72 px-2 py-3">
            {!work.data ? <Skeleton className="h-full" /> : (
              <ResponsiveContainer>
                <BarChart data={work.data.members} layout="vertical" margin={{ left: 24, right: 12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: "var(--muted)" }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="assignee_name" width={110} tick={{ fontSize: 11, fill: "var(--muted)" }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--surface-2)" }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="in_progress" stackId="a" name="In progress" fill="#0ea5e9" />
                  <Bar dataKey="blocked" stackId="a" name="Blocked" fill="#f43f5e" />
                  <Bar dataKey="overdue" name="Overdue" fill="#f59e0b" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>

      <Card className="mt-4" title="Project health" description="Score blends overdue load, blocked work, schedule pressure and completion">
        {!health.data ? <Skeleton className="m-4 h-48" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-b border-base text-xs text-muted"><tr>
                {["Project", "Health", "Score", "Completion", "Open", "Blocked", "Overdue", "On-time", "Median cycle"].map((h) => <th key={h} scope="col" className="px-4 py-2.5 text-left font-medium">{h}</th>)}
              </tr></thead>
              <tbody className="divide-y divide-[var(--border)]">
                {health.data.projects.map((p: any) => (
                  <tr key={p.project_id}>
                    <td className="px-4 py-2.5 font-medium">{p.project_name}</td>
                    <td className="px-4 py-2.5"><Badge tone={HEALTH[p.health].tone}>{HEALTH[p.health].label}</Badge></td>
                    <td className="px-4 py-2.5"><div className="flex items-center gap-2"><span className="w-7 tabular-nums">{p.health_score}</span><Progress value={p.health_score} className="w-20" /></div></td>
                    <td className="px-4 py-2.5 tabular-nums">{p.completion_rate ?? 0}%</td>
                    <td className="px-4 py-2.5 tabular-nums">{p.open}</td>
                    <td className="px-4 py-2.5 tabular-nums">{p.blocked}</td>
                    <td className={cx("px-4 py-2.5 tabular-nums", p.overdue > 0 && "font-medium text-rose-600")}>{p.overdue}</td>
                    <td className="px-4 py-2.5 tabular-nums">{p.on_time_rate == null ? "—" : `${p.on_time_rate}%`}</td>
                    <td className="px-4 py-2.5 tabular-nums">{hours(p.cycle_time_hours.median)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {work.data && (
        <Card className="mt-4" title="Capacity" description={`Team average: ${work.data.average_open_per_person} open tasks per person`}>
          <ul className="grid gap-px bg-[var(--border)] sm:grid-cols-2 lg:grid-cols-3">
            {work.data.members.map((m: any) => (
              <li key={m.assignee_id} className="flex items-center justify-between bg-[var(--surface)] px-5 py-3 text-sm">
                <span className="inline-flex items-center gap-2"><Users className="size-4 text-muted" />{m.assignee_name}</span>
                <span className="flex items-center gap-2"><span className="text-muted">{m.open} open · {m.completed_in_window} done</span>{m.overloaded && <Badge tone="red">Overloaded</Badge>}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
