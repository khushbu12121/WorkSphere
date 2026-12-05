"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellOff, CheckCheck } from "lucide-react";
import { api, type Page } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { useOrgKey } from "@/lib/queries";
import { Badge, Button, Card, cx, EmptyState, ErrorState, PageHeader, Pagination, Skeleton, Tabs } from "@/components/ui";

interface N { id: string; type: string; title: string; body: string | null; link: string | null; readAt: string | null; createdAt: string }
const TONE: Record<string, string> = { TASK_ASSIGNED: "indigo", TASK_OVERDUE: "red", TASK_STATUS_CHANGED: "blue", TASK_COMMENT: "violet", MILESTONE_COMPLETED: "green" };

export default function NotificationsPage() {
  const org = useOrgKey();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"all" | "unread">("unread");
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ["notifications", org, tab, page], queryFn: () => api<Page<N>>("/notifications", { query: { page, pageSize: 20, unread: tab === "unread" ? "true" : undefined } }) });
  const inv = () => qc.invalidateQueries({ queryKey: ["notifications"] });
  const read = useMutation({ mutationFn: (id: string) => api(`/notifications/${id}/read`, { method: "POST" }), onSuccess: inv });
  const readAll = useMutation({ mutationFn: () => api("/notifications/read-all", { method: "POST" }), onSuccess: inv });

  return (
    <>
      <PageHeader title="Notifications" description="Assignments, reminders, comments and milestone updates — delivered by background jobs, exactly once."
        actions={<Button variant="secondary" icon={<CheckCheck className="size-4" />} loading={readAll.isPending} onClick={() => readAll.mutate()}>Mark all as read</Button>} />
      <Card>
        <div className="px-5 pt-2"><Tabs value={tab} onChange={(v) => { setTab(v); setPage(1); }} tabs={[{ id: "unread", label: "Unread" }, { id: "all", label: "All" }]} /></div>
        {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <div className="p-5"><Skeleton className="h-60" /></div> : q.data!.data.length === 0 ? (
          <EmptyState icon={<BellOff className="size-5" />} title={tab === "unread" ? "You’re all caught up" : "No notifications yet"} />
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {q.data!.data.map((n) => (
              <li key={n.id} className={cx("flex items-start gap-3 px-5 py-3.5", !n.readAt && "bg-brand-50/40 dark:bg-brand-950/20")}>
                <span className={cx("mt-1.5 size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-brand-500")} aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={TONE[n.type] ?? "gray"}>{n.type.replace(/_/g, " ").toLowerCase()}</Badge>
                    <span className="text-xs text-muted">{timeAgo(n.createdAt)}</span>
                  </div>
                  <p className="mt-1 text-sm font-medium">{n.link ? <Link href={n.link} onClick={() => !n.readAt && read.mutate(n.id)} className="hover:text-brand-600">{n.title}</Link> : n.title}</p>
                  {n.body && <p className="text-sm text-muted">{n.body}</p>}
                </div>
                {!n.readAt && <Button size="sm" variant="ghost" onClick={() => read.mutate(n.id)}>Mark read</Button>}
              </li>
            ))}
          </ul>
        )}
        <Pagination meta={q.data?.meta} onPage={setPage} />
      </Card>
    </>
  );
}
