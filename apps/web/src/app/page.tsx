import Link from "next/link";
import { ArrowRight, Bell, Boxes, GitBranch, LineChart, Lock, ShieldCheck, Workflow, Zap } from "lucide-react";
import { Logo } from "@/components/Logo";

/** Public landing page — a pure server component (no client JS needed). */
export default function Landing() {
  const features = [
    { icon: Boxes, title: "Projects, milestones & tasks", text: "Kanban and list views, subtasks, labels, attachments and a full activity history on every task." },
    { icon: Workflow, title: "Workflow automation", text: "Rule-based triggers notify assignees, chase overdue work and keep project progress current automatically." },
    { icon: Zap, title: "Real-time collaboration", text: "Live board updates over WebSockets. Conflicting edits are detected — never silently overwritten." },
    { icon: LineChart, title: "Delivery analytics", text: "Project health, workload, cycle time and on-time delivery from a dedicated analytics service." },
    { icon: Lock, title: "Tenant isolation", text: "Every query is scoped to your organization. Cross-tenant access attempts are tested and rejected." },
    { icon: ShieldCheck, title: "Audit-ready", text: "Role-based access for owners, managers, members and auditors, with an exportable audit trail." },
  ];
  return (
    <div className="relative min-h-screen overflow-hidden">
      <div className="grid-bg pointer-events-none absolute inset-0 -z-10 h-[640px]" />
      <div className="pointer-events-none absolute left-1/2 top-[-240px] -z-10 h-[520px] w-[900px] -translate-x-1/2 rounded-full bg-brand-500/20 blur-3xl" />
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Logo className="text-lg" />
        <nav className="flex items-center gap-2 text-sm">
          <Link href="/login" className="rounded-lg px-3 py-2 font-medium text-muted hover:text-[var(--text)]">Sign in</Link>
          <Link href="/register" className="rounded-lg bg-brand-600 px-3.5 py-2 font-medium text-white shadow-sm hover:bg-brand-700">Start free</Link>
        </nav>
      </header>
      <main id="main" className="mx-auto max-w-6xl px-6">
        <section className="pb-16 pt-14 text-center sm:pt-24">
          <span className="inline-flex items-center gap-2 rounded-full border border-base bg-[var(--surface)] px-3 py-1 text-xs font-medium text-muted">
            <GitBranch className="size-3.5 text-brand-500" /> Multi-tenant · Workflow automation · Real-time
          </span>
          <h1 className="mx-auto mt-6 max-w-3xl text-4xl font-semibold tracking-tight sm:text-6xl">
            Plan, automate and ship work <span className="bg-gradient-to-r from-brand-500 to-violet-500 bg-clip-text text-transparent">without the chaos</span>
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base text-muted sm:text-lg">
            WorkSphere gives every organization its own secure workspace for projects, tasks, automation and delivery analytics.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/login" className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-brand-600/25 hover:bg-brand-700">
              Open the demo workspace <ArrowRight className="size-4" />
            </Link>
            <a href="/api/docs" className="inline-flex items-center gap-2 rounded-lg border border-base bg-[var(--surface)] px-5 py-2.5 text-sm font-medium hover:bg-[var(--surface-2)]">API documentation</a>
          </div>
        </section>
        <section className="grid gap-4 pb-20 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => (
            <div key={f.title} className="surface rounded-xl p-5">
              <f.icon className="size-5 text-brand-600 dark:text-brand-400" aria-hidden />
              <h2 className="mt-3 text-sm font-semibold">{f.title}</h2>
              <p className="mt-1.5 text-sm text-muted">{f.text}</p>
            </div>
          ))}
        </section>
        <section className="surface mb-20 flex flex-col items-start justify-between gap-4 rounded-2xl p-6 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <Bell className="size-5 text-brand-600" />
            <p className="text-sm"><span className="font-semibold">Demo accounts:</span> <span className="text-muted">owner@acme.test, pm@acme.test, dev1@acme.test, auditor@acme.test, admin@worksphere.test — password </span><code className="rounded surface-2 px-1.5 py-0.5 text-xs">Password123!</code></p>
          </div>
          <Link href="/login" className="text-sm font-medium text-brand-600 hover:underline">Sign in →</Link>
        </section>
      </main>
      <footer className="border-t border-base py-6 text-center text-xs text-muted">WorkSphere · synthetic demo data only</footer>
    </div>
  );
}
