"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Clock, FolderKanban, Gauge, ListTodo, Rocket } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useOrgKey } from "@/lib/queries";
import { describeActivity, fmtDate, STATUS_LABEL, timeAgo } from "@/lib/format";
import { Avatar, Badge, Card, EmptyState, ErrorState, PageHeader, Progress, Skeleton, priorityTone, statusTone } from "@/components/ui";

const STATUS_COLORS: Record<string, string> = { TODO: "#94a3b8", IN_PROGRESS: "#0ea5e9", IN_REVIEW: "#8b5cf6", BLOCKED: "#f43f5e", DONE: "#10b981" };
const tooltipStyle = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12, color: "var(--text)" };

interface Dash {
  stats: Record<string, number>;
  tasksByStatus: Array<{ status: string; count: number }>;
  projectProgress: Array<{ id: string; name: string; key: string; progress: number; status: string; dueDate: string | null }>;
  upcomingDeadlines: Array<{ id: string; title: string; dueDate: string; priority: string; status: string; projectKey: string; number: number; assigneeName: string | null }>;
  recentActivity: Array<{ id: string; type: string; payload: any; createdAt: string; actorName: string | null; taskId: string | null; projectId: string | null }>;
  workload: Array<{ userId: string; name: string; todo: number; inProgress: number; blocked: number; overdue: number; completed30: number }>;
  weeklyThroughput: Array<{ week: string; completed: number; created: number }>;
}

function Stat({ label, value, icon: Icon, tone, hint }: { label: string; value: number | string; icon: typeof Rocket; tone: string; hint?: string }) {
  return (
    <div className="surface rounded-xl p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted">{label}</span>
        <span className={`rounded-lg p-1.5 ${tone}`}><Icon className="size-4" aria-hidden /></span>
      </div>
      <div className="mt-2 text-2xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}
    </div>
  );
}

export default function DashboardPage() {
  const { user, org } = useAuth();
  const orgKey = useOrgKey();
  const q = useQuery({ queryKey: ["dashboard", orgKey], queryFn: () => api<{ data: Dash }>("/dashboard").then((r) => r.data), enabled: !!org });

  if (!org) return <EmptyState title="No organization yet" description={user?.isPlatformAdmin ? "Use the platform admin console." : "Ask an owner for an invitation, or create an organization."} />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const s = d?.stats;

  return (
    <>
      <PageHeader title={`Good ${new Date().getHours() < 12 ? "morning" : new Date().getHours() < 18 ? "afternoon" : "evening"}, ${user?.name.split(" ")[0]}`} description={`Here’s what’s happening across ${org.name}.`} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {!s ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-[98px]" />) : <>
          <Stat label="Total projects" value={s.totalProjects} icon={FolderKanban} tone="bg-brand-50 text-brand-600 dark:bg-brand-950" />
          <Stat label="Active projects" value={s.activeProjects} icon={Rocket} tone="bg-sky-50 text-sky-600 dark:bg-sky-950" />
          <Stat label="Completed tasks" value={s.completedTasks} icon={CheckCircle2} tone="bg-emerald-50 text-emerald-600 dark:bg-emerald-950" hint={`${s.completedLast30Days} in last 30 days`} />
          <Stat label="Pending tasks" value={s.pendingTasks} icon={ListTodo} tone="bg-violet-50 text-violet-600 dark:bg-violet-950" />
          <Stat label="Overdue tasks" value={s.overdueTasks} icon={AlertTriangle} tone="bg-rose-50 text-rose-600 dark:bg-rose-950" />
          <Stat label="Team productivity" value={`${s.completionRate}%`} icon={Gauge} tone="bg-amber-50 text-amber-600 dark:bg-amber-950" hint="tasks completed" />
        </>}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card title="Delivery throughput" description="Tasks created vs completed per week (last 8 weeks)" className="xl:col-span-2">
          <div className="h-64 px-2 py-3">
            {!d ? <Skeleton className="h-full" /> : (
              <ResponsiveContainer>
                <AreaChart data={d.weeklyThroughput} margin={{ left: -16, right: 12, top: 8 }}>
                  <defs>
                    <linearGradient id="gc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6366f1" stopOpacity={0.35} /><stop offset="1" stopColor="#6366f1" stopOpacity={0} /></linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="week" tickFormatter={(w) => fmtDate(w).replace(/, \d{4}/, "")} tick={{ fontSize: 11, fill: "var(--muted)" }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "var(--muted)" }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} labelFormatter={(w) => `Week of ${fmtDate(w as string)}`} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Area type="monotone" dataKey="completed" name="Completed" stroke="#6366f1" fill="url(#gc)" strokeWidth={2} />
                  <Area type="monotone" dataKey="created" name="Created" stroke="#94a3b8" fill="transparent" strokeDasharray="4 3" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
        <Card title="Tasks by status">
          <div className="h-64 p-3">
            {!d ? <Skeleton className="h-full" /> : d.tasksByStatus.length === 0 ? <EmptyState title="No tasks yet" /> : (
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={d.tasksByStatus.map((x) => ({ ...x, name: STATUS_LABEL[x.status] }))} dataKey="count" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={2}>
                    {d.tasksByStatus.map((x) => <Cell key={x.status} fill={STATUS_COLORS[x.status]} />)}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card title="Workload distribution" description="Open work per teammate" className="xl:col-span-2">
          <div className="h-72 px-2 py-3">
            {!d ? <Skeleton className="h-full" /> : d.workload.length === 0 ? <EmptyState title="No assigned work" /> : (
              <ResponsiveContainer>
                <BarChart data={d.workload} margin={{ left: -16, right: 12, top: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: "var(--muted)" }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "var(--muted)" }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--surface-2)" }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="todo" stackId="a" name="To do" fill="#94a3b8" />
                  <Bar dataKey="inProgress" stackId="a" name="In progress" fill="#0ea5e9" />
                  <Bar dataKey="blocked" stackId="a" name="Blocked" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
        <Card title="Project progress" action={<Link href="/projects" className="text-xs font-medium text-brand-600 hover:underline">All projects</Link>}>
          <ul className="divide-y divide-[var(--border)]">
            {!d ? <li className="p-4"><Skeleton className="h-40" /></li> : d.projectProgress.map((p) => (
              <li key={p.id} className="px-5 py-3">
                <div className="flex items-center justify-between gap-2">
                  <Link href={`/projects/${p.id}`} className="truncate text-sm font-medium hover:text-brand-600">{p.name}</Link>
                  <span className="text-xs tabular-nums text-muted">{p.progress}%</span>
                </div>
                <Progress value={p.progress} className="mt-2" />
                <div className="mt-1.5 flex items-center gap-2 text-[11px] text-muted"><Badge tone={statusTone(p.status)}>{p.status.replace("_", " ")}</Badge> due {fmtDate(p.dueDate)}</div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Upcoming deadlines" description="Next 14 days">
          {!d ? <div className="p-4"><Skeleton className="h-40" /></div> : d.upcomingDeadlines.length === 0 ? <EmptyState icon={<Clock className="size-5" />} title="Nothing due soon" /> : (
            <ul className="divide-y divide-[var(--border)]">
              {d.upcomingDeadlines.map((t) => (
                <li key={t.id} className="flex items-center gap-3 px-5 py-2.5">
                  <span className="w-16 shrink-0 font-mono text-[11px] text-muted">{t.projectKey}-{t.number}</span>
                  <Link href={`/tasks/${t.id}`} className="min-w-0 flex-1 truncate text-sm hover:text-brand-600">{t.title}</Link>
                  <Badge tone={priorityTone(t.priority)}>{t.priority}</Badge>
                  <span className="w-20 text-right text-xs text-muted">{fmtDate(t.dueDate).replace(/, \d{4}/, "")}</span>
                  <Avatar name={t.assigneeName} size={22} />
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Recent activity">
          {!d ? <div className="p-4"><Skeleton className="h-40" /></div> : (
            <ol className="max-h-[360px] space-y-0 overflow-y-auto px-5 py-3">
              {d.recentActivity.map((a) => (
                <li key={a.id} className="flex gap-3 py-2">
                  <Avatar name={a.actorName ?? "System"} size={24} />
                  <div className="min-w-0 text-sm">
                    <span className="font-medium">{a.actorName ?? "System"}</span>{" "}
                    <span className="text-muted">{describeActivity(a.type, a.payload)}</span>
                    {a.taskId && <Link className="ml-1 text-xs text-brand-600 hover:underline" href={`/tasks/${a.taskId}`}>view</Link>}
                    <div className="text-[11px] text-muted">{timeAgo(a.createdAt)}</div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </>
  );
}
