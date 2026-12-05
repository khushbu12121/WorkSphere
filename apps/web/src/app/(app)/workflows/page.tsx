"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowRight, Bell, Clock, Gauge, ListChecks, Workflow, Zap } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { fmtDateTime } from "@/lib/format";
import { useOrgKey } from "@/lib/queries";
import { Badge, Card, cx, ErrorState, PageHeader, Skeleton } from "@/components/ui";

interface Rule { id: string; name: string; description: string | null; trigger: string; action: string; enabled: boolean; runCount: number; lastRunAt: string | null }
const ACTION_ICON: Record<string, typeof Bell> = { NOTIFY_ASSIGNEE: Bell, CREATE_REMINDER: Clock, UPDATE_PROJECT_PROGRESS: Gauge, RECORD_ACTIVITY: ListChecks, NOTIFY_PROJECT_MANAGER: Bell };
const human = (s: string) => s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

export default function WorkflowsPage() {
  const { role } = useAuth();
  const org = useOrgKey();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["workflows", org], queryFn: () => api<{ data: Rule[] }>("/workflows").then((r) => r.data) });
  const manage = can(role, "workflow:manage");
  const toggle = useMutation({
    mutationFn: (r: Rule) => api(`/workflows/${r.id}`, { method: "PATCH", body: { enabled: !r.enabled } }),
    onMutate: async (r) => qc.setQueryData<Rule[]>(["workflows", org], (old) => old?.map((x) => (x.id === r.id ? { ...x, enabled: !x.enabled } : x))),
    onSuccess: (_d, r) => toast.success(`${r.name} ${r.enabled ? "disabled" : "enabled"}`),
    onError: (e) => { toast.error(errorMessage(e)); qc.invalidateQueries({ queryKey: ["workflows"] }); },
  });

  return (
    <>
      <PageHeader title="Workflow automation" description="Rules run inside the same transaction as the change that triggers them; notifications are queued with idempotency keys so retries never duplicate." />
      {q.error ? <ErrorState error={q.error} /> : !q.data ? <Skeleton className="h-96" /> : (
        <div className="grid gap-4 lg:grid-cols-2">
          {q.data.map((r) => {
            const Icon = ACTION_ICON[r.action] ?? Zap;
            return (
              <Card key={r.id} className={cx(!r.enabled && "opacity-70")}>
                <div className="flex items-start gap-4 p-5">
                  <span className={cx("rounded-xl p-2.5", r.enabled ? "bg-brand-50 text-brand-600 dark:bg-brand-950" : "surface-2 text-muted")}><Workflow className="size-5" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <h2 className="font-semibold">{r.name}</h2>
                      <button role="switch" aria-checked={r.enabled} aria-label={`${r.enabled ? "Disable" : "Enable"} ${r.name}`} disabled={!manage} onClick={() => toggle.mutate(r)}
                        className={cx("relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed", r.enabled ? "bg-brand-600" : "bg-slate-300 dark:bg-slate-700")}>
                        <span className={cx("absolute top-0.5 size-5 rounded-full bg-white shadow transition-all", r.enabled ? "left-[22px]" : "left-0.5")} />
                      </button>
                    </div>
                    {r.description && <p className="mt-1 text-sm text-muted">{r.description}</p>}
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                      <Badge tone="violet">When: {human(r.trigger)}</Badge><ArrowRight className="size-3.5 text-muted" /><Badge tone="indigo"><Icon className="size-3" /> {human(r.action)}</Badge>
                    </div>
                    <p className="mt-3 text-xs text-muted">Ran {r.runCount} times{r.lastRunAt && ` · last ${fmtDateTime(r.lastRunAt)}`}</p>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {!manage && <p className="mt-4 text-sm text-muted">You can view rules; only owners and project managers can enable or disable them.</p>}
    </>
  );
}
