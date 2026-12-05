"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { api, refreshAccessToken, tokenStore } from "./api";
import type { Role } from "./permissions";

export interface User { id: string; email: string; name: string; isPlatformAdmin: boolean }
export interface OrgSummary { id: string; name: string; slug: string; plan: string; role: Role }

interface AuthState {
  status: "loading" | "authenticated" | "anonymous";
  user: User | null;
  orgs: OrgSummary[];
  org: OrgSummary | null;
  role: Role | null;
  login: (email: string, password: string) => Promise<void>;
  completeLogin: (accessToken: string, preferredOrgId?: string) => Promise<void>;
  logout: () => Promise<void>;
  switchOrg: (id: string) => void;
  reload: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);
const ORG_KEY = "ws.currentOrg"; // only the org id (non-sensitive) is persisted

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [status, setStatus] = useState<AuthState["status"]>("loading");
  const [user, setUser] = useState<User | null>(null);
  const [orgs, setOrgs] = useState<OrgSummary[]>([]);
  const [orgId, setOrgId] = useState<string | null>(null);

  const loadMe = useCallback(async (preferred?: string) => {
    const me = await api<{ data: { user: User; organizations: OrgSummary[] } }>("/me");
    setUser(me.data.user);
    setOrgs(me.data.organizations);
    const stored = preferred ?? (typeof window !== "undefined" ? localStorage.getItem(ORG_KEY) : null);
    const chosen = me.data.organizations.find((o) => o.id === stored) ?? me.data.organizations[0] ?? null;
    tokenStore.setOrg(chosen?.id ?? null);
    setOrgId(chosen?.id ?? null);
    if (chosen) localStorage.setItem(ORG_KEY, chosen.id);
    setStatus("authenticated");
  }, []);

  useEffect(() => {
    tokenStore.onAuthLost(() => {
      tokenStore.set(null);
      setStatus("anonymous");
      router.replace("/login?expired=1");
    });
    (async () => {
      if (await refreshAccessToken()) {
        try { await loadMe(); } catch { setStatus("anonymous"); }
      } else setStatus("anonymous");
    })();
  }, [loadMe, router]);

  const completeLogin = useCallback(async (accessToken: string, preferredOrgId?: string) => {
    tokenStore.set(accessToken);
    await loadMe(preferredOrgId);
  }, [loadMe]);

  const login = useCallback(async (email: string, password: string) => {
    const r = await api<{ data: { accessToken: string } }>("/auth/login", { method: "POST", body: { email, password } });
    await completeLogin(r.data.accessToken);
  }, [completeLogin]);

  const logout = useCallback(async () => {
    try { await api("/auth/logout", { method: "POST" }); } catch { /* ignore */ }
    tokenStore.set(null);
    tokenStore.setOrg(null);
    qc.clear();
    setUser(null);
    setOrgs([]);
    setStatus("anonymous");
    router.replace("/login");
  }, [qc, router]);

  const switchOrg = useCallback((id: string) => {
    tokenStore.setOrg(id);
    localStorage.setItem(ORG_KEY, id);
    setOrgId(id);
    qc.clear(); // never show cached data from the previous tenant
    router.push("/dashboard");
  }, [qc, router]);

  const org = orgs.find((o) => o.id === orgId) ?? null;
  const value = useMemo<AuthState>(() => ({
    status, user, orgs, org, role: org?.role ?? null, login, completeLogin, logout, switchOrg, reload: () => loadMe(orgId ?? undefined),
  }), [status, user, orgs, org, login, completeLogin, logout, switchOrg, loadMe, orgId]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth must be used inside AuthProvider");
  return c;
}
