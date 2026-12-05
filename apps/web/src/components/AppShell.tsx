"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity, BarChart3, Bell, Building2, CheckSquare, ChevronsUpDown, FolderKanban, LayoutDashboard, LogOut, Menu, Moon, ScrollText,
  Settings, ShieldAlert, Sun, Users, Workflow, X, Eye,
} from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { can, ROLE_LABEL, type Role } from "@/lib/permissions";
import { useRealtime } from "@/lib/realtime";
import { Avatar, cx, Skeleton } from "@/components/ui";
import { Logo } from "@/components/Logo";

interface NavItem { href: string; label: string; icon: typeof LayoutDashboard; show: (r: Role | null, admin: boolean) => boolean }

/** Role-specific navigation: each role sees only the areas it can use. */
const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, show: (r) => !!r },
  { href: "/projects", label: "Projects", icon: FolderKanban, show: (r) => !!r },
  { href: "/tasks", label: "Tasks", icon: CheckSquare, show: (r) => !!r },
  { href: "/notifications", label: "Notifications", icon: Bell, show: (r) => !!r },
  { href: "/analytics", label: "Analytics", icon: BarChart3, show: (r) => !!r },
  { href: "/workflows", label: "Workflows", icon: Workflow, show: (r) => !!r && r !== "AUDITOR" },
  { href: "/team", label: "Team", icon: Users, show: (r) => !!r },
  { href: "/audit", label: "Audit log", icon: ScrollText, show: (r) => can(r, "audit:read") },
  { href: "/settings", label: "Settings", icon: Settings, show: (r) => r === "OWNER" },
  { href: "/admin", label: "Platform admin", icon: ShieldAlert, show: (_r, admin) => admin },
];

function useTheme() {
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);
  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try { localStorage.setItem("ws.theme", next ? "dark" : "light"); } catch { /* ignore */ }
  };
  return { dark, toggle };
}

function OrgSwitcher() {
  const { org, orgs, switchOrg } = useAuth();
  const [open, setOpen] = useState(false);
  if (!org) return null;
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open} className="flex w-full items-center gap-2.5 rounded-lg border border-base bg-[var(--surface)] px-2.5 py-2 text-left hover:bg-[var(--surface-2)]">
        <span className="flex size-7 items-center justify-center rounded-md bg-brand-600 text-xs font-semibold text-white">{org.name[0]}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{org.name}</span>
          <span className="block truncate text-[11px] text-muted">{ROLE_LABEL[org.role]} · {org.plan}</span>
        </span>
        <ChevronsUpDown className="size-4 text-muted" />
      </button>
      {open && (
        <ul role="listbox" className="surface absolute inset-x-0 z-30 mt-1 overflow-hidden rounded-lg py-1 shadow-xl">
          {orgs.map((o) => (
            <li key={o.id}>
              <button role="option" aria-selected={o.id === org.id} onClick={() => { setOpen(false); if (o.id !== org.id) switchOrg(o.id); }}
                className={cx("flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-[var(--surface-2)]", o.id === org.id && "font-semibold text-brand-600")}>
                <Building2 className="size-4 text-muted" /> <span className="flex-1 truncate">{o.name}</span><span className="text-[10px] text-muted">{ROLE_LABEL[o.role]}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { role, user } = useAuth();
  return (
    <div className="flex h-full flex-col gap-4 p-3">
      <div className="px-2 pt-1"><Logo /></div>
      <OrgSwitcher />
      <nav aria-label="Main" className="flex-1 space-y-0.5">
        {NAV.filter((n) => n.show(role, !!user?.isPlatformAdmin)).map((n) => {
          const active = pathname === n.href || pathname.startsWith(n.href + "/");
          return (
            <Link key={n.href} href={n.href} onClick={onNavigate} aria-current={active ? "page" : undefined}
              className={cx("flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors",
                active ? "bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300" : "text-muted hover:bg-[var(--surface-2)] hover:text-[var(--text)]")}>
              <n.icon className="size-4" aria-hidden /> {n.label}
            </Link>
          );
        })}
      </nav>
      <div className="rounded-lg surface-2 p-3 text-xs text-muted">
        <div className="flex items-center gap-1.5 font-medium text-[var(--text)]"><Activity className="size-3.5 text-emerald-500" /> Live updates on</div>
        <p className="mt-1">Changes from teammates appear instantly.</p>
      </div>
    </div>
  );
}

function NotificationBell() {
  const q = useQuery({ queryKey: ["notifications", "count"], queryFn: () => api<{ data: { count: number } }>("/notifications/unread-count"), refetchInterval: 60_000 });
  const n = q.data?.data.count ?? 0;
  return (
    <Link href="/notifications" className="relative rounded-lg p-2 text-muted hover:bg-[var(--surface-2)] hover:text-[var(--text)]" aria-label={`Notifications, ${n} unread`}>
      <Bell className="size-5" />
      {n > 0 && <span className="absolute right-1 top-1 flex min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-semibold leading-4 text-white">{n > 99 ? "99+" : n}</span>}
    </Link>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { status, user, org, role, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { dark, toggle } = useTheme();
  useRealtime(org?.id ?? null, user?.id ?? null);

  useEffect(() => { if (status === "anonymous") router.replace(`/login?next=${encodeURIComponent(pathname)}`); }, [status, router, pathname]);

  if (status !== "authenticated") {
    return (
      <div className="flex min-h-screen">
        <div className="hidden w-64 border-r border-base p-4 lg:block"><Skeleton className="h-8 w-32" /><Skeleton className="mt-6 h-10" /><Skeleton className="mt-6 h-64" /></div>
        <div className="flex-1 p-8"><Skeleton className="h-8 w-60" /><div className="mt-6 grid gap-4 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div></div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r border-base bg-[var(--surface)] lg:block">
        <Sidebar />
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-950/50" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 bg-[var(--surface)] shadow-2xl">
            <button className="absolute right-2 top-3 rounded-md p-2 text-muted" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X className="size-4" /></button>
            <Sidebar onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-base bg-[var(--surface)]/85 px-4 backdrop-blur sm:px-6">
          <button className="rounded-md p-2 text-muted lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu"><Menu className="size-5" /></button>
          <div className="flex-1">
            {role === "AUDITOR" && <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-300"><Eye className="size-3.5" /> Read-only auditor access</span>}
            {!org && <span className="text-sm text-muted">You are not a member of any organization yet.</span>}
          </div>
          <button onClick={toggle} className="rounded-lg p-2 text-muted hover:bg-[var(--surface-2)]" aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}>
            {dark ? <Sun className="size-5" /> : <Moon className="size-5" />}
          </button>
          {org && <NotificationBell />}
          <div className="ml-1 flex items-center gap-2 border-l border-base pl-3">
            <Avatar name={user?.name} size={30} />
            <div className="hidden text-left sm:block">
              <div className="text-sm font-medium leading-4">{user?.name}</div>
              <div className="text-[11px] text-muted">{user?.isPlatformAdmin ? "Platform admin" : role ? ROLE_LABEL[role] : ""}</div>
            </div>
            <button onClick={logout} className="rounded-lg p-2 text-muted hover:bg-[var(--surface-2)]" aria-label="Sign out" title="Sign out"><LogOut className="size-4" /></button>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
