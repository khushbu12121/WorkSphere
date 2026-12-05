"use client";

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarDays, CreditCard, Download, FlaskConical } from "lucide-react";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useOrgKey } from "@/lib/queries";
import { Badge, Button, Card, cx, EmptyState, Field, Input, PageHeader, Skeleton } from "@/components/ui";

const PLANS = [
  { id: "FREE", price: "$0", features: ["Up to 5 projects", "Core workflows"] },
  { id: "PRO", price: "$12/user", features: ["Unlimited projects", "Analytics", "Integrations"] },
  { id: "ENTERPRISE", price: "Custom", features: ["SSO-ready", "Audit export", "Priority support"] },
];

export default function SettingsPage() {
  const { role, reload } = useAuth();
  const org = useOrgKey();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["org", org], queryFn: () => api<{ data: any }>("/org").then((r) => r.data) });
  const [name, setName] = useState("");
  useEffect(() => { if (q.data) setName(q.data.name); }, [q.data]);

  const rename = useMutation({ mutationFn: () => api("/org", { method: "PATCH", body: { name } }), onSuccess: async () => { toast.success("Organization updated"); await reload(); qc.invalidateQueries({ queryKey: ["org"] }); }, onError: (e) => toast.error(errorMessage(e)) });
  const checkout = useMutation({
    mutationFn: (plan: string) => api<{ data: any }>("/billing/checkout", { method: "POST", body: { plan } }),
    onSuccess: async (r) => { toast.success(`Plan changed to ${r.data.plan}`, { description: "Sandbox only — no payment was taken." }); await reload(); qc.invalidateQueries({ queryKey: ["org"] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const ics = async () => {
    const res = await api<Response>("/calendar/export.ics", { raw: true });
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a"); a.href = url; a.download = "worksphere.ics"; a.click(); URL.revokeObjectURL(url);
  };

  if (role !== "OWNER") return <EmptyState title="Owners only" description="Organization settings can only be changed by an owner." />;
  if (!q.data) return <Skeleton className="h-96" />;
  return (
    <>
      <PageHeader title="Settings" description="Organization profile, subscription (sandbox) and integrations." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Organization" className="lg:col-span-1">
          <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); rename.mutate(); }}>
            <Field label="Name" htmlFor="org-name"><Input id="org-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="Slug" htmlFor="org-slug"><Input id="org-slug" value={q.data.slug} disabled /></Field>
            <p className="text-xs text-muted">{q.data.memberCount} members · ID <code>{q.data.id.slice(0, 8)}</code></p>
            <Button type="submit" loading={rename.isPending} disabled={name.trim().length < 2 || name === q.data.name}>Save</Button>
          </form>
        </Card>
        <Card title={<span className="inline-flex items-center gap-2"><CreditCard className="size-4" /> Subscription</span>} description="Sandbox payment adapter — simulated, never charges a card" className="lg:col-span-2">
          <div className="grid gap-3 p-5 sm:grid-cols-3">
            {PLANS.map((p) => (
              <div key={p.id} className={cx("rounded-xl border p-4", q.data.plan === p.id ? "border-brand-500 ring-2 ring-brand-500/20" : "border-base")}>
                <div className="flex items-center justify-between"><span className="font-semibold">{p.id[0] + p.id.slice(1).toLowerCase()}</span>{q.data.plan === p.id && <Badge tone="indigo">Current</Badge>}</div>
                <div className="mt-1 text-lg font-semibold">{p.price}</div>
                <ul className="mt-2 space-y-1 text-xs text-muted">{p.features.map((f) => <li key={f}>• {f}</li>)}</ul>
                <Button size="sm" variant={q.data.plan === p.id ? "secondary" : "primary"} className="mt-3 w-full" disabled={q.data.plan === p.id} loading={checkout.isPending && checkout.variables === p.id} onClick={() => checkout.mutate(p.id)}>
                  {q.data.plan === p.id ? "Active" : "Switch (sandbox)"}
                </Button>
              </div>
            ))}
          </div>
          <p className="flex items-center gap-1.5 px-5 pb-4 text-xs text-muted"><FlaskConical className="size-3.5" /> Plan changes flow through a signed, idempotent webhook (<code>/api/v1/webhooks/billing-sandbox</code>).</p>
        </Card>
        <Card title={<span className="inline-flex items-center gap-2"><CalendarDays className="size-4" /> Calendar</span>} description="Subscribe to due dates and milestones in Google Calendar, Outlook or Apple Calendar" className="lg:col-span-3">
          <div className="flex flex-wrap items-center gap-3 p-5 text-sm">
            <Button variant="secondary" icon={<Download className="size-4" />} onClick={ics}>Download organization calendar (.ics)</Button>
            <span className="text-muted">Per-project exports are available on each project page.</span>
          </div>
        </Card>
      </div>
    </>
  );
}
