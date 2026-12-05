/**
 * Typed API client.
 * - Access token lives in memory only (never localStorage) → not readable by injected scripts after reload.
 * - The refresh token is an httpOnly cookie; on 401 we call /auth/refresh once (single-flight) and retry.
 * - The active organization is sent as X-Org-Id on every tenant-scoped request.
 */
export interface ApiErrorBody { code: string; message: string; details?: any; requestId?: string }

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: any, public requestId?: string) {
    super(message);
  }
}

let accessToken: string | null = null;
let orgId: string | null = null;
let onAuthLost: (() => void) | null = null;

export const tokenStore = {
  get: () => accessToken,
  set: (t: string | null) => { accessToken = t; },
  setOrg: (id: string | null) => { orgId = id; },
  getOrg: () => orgId,
  onAuthLost: (fn: () => void) => { onAuthLost = fn; },
};

let refreshing: Promise<boolean> | null = null;
export async function refreshAccessToken(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const res = await fetch("/api/v1/auth/refresh", { method: "POST", credentials: "include" });
      if (!res.ok) return false;
      const body = await res.json();
      accessToken = body.data.accessToken;
      return true;
    } catch {
      return false;
    } finally {
      setTimeout(() => { refreshing = null; }, 0);
    }
  })();
  return refreshing;
}

type Opts = Omit<RequestInit, "body"> & { body?: unknown; query?: Record<string, string | number | boolean | undefined | null>; raw?: boolean };

export async function api<T = any>(path: string, opts: Opts = {}, retried = false): Promise<T> {
  const qs = opts.query
    ? "?" + new URLSearchParams(Object.entries(opts.query).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => [k, String(v)])).toString()
    : "";
  const headers = new Headers(opts.headers);
  const isForm = typeof FormData !== "undefined" && opts.body instanceof FormData;
  if (opts.body !== undefined && !isForm) headers.set("Content-Type", "application/json");
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  if (orgId && !headers.has("X-Org-Id")) headers.set("X-Org-Id", orgId);
  const res = await fetch(`/api/v1${path}${qs}`, {
    ...opts,
    headers,
    credentials: "include",
    body: opts.body === undefined ? undefined : isForm ? (opts.body as FormData) : JSON.stringify(opts.body),
  });
  if (res.status === 401 && !retried && !path.startsWith("/auth/")) {
    if (await refreshAccessToken()) return api<T>(path, opts, true);
    onAuthLost?.();
  }
  if (res.status === 204) return undefined as T;
  if (opts.raw) return res as unknown as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e: ApiErrorBody = body.error ?? { code: "HTTP_" + res.status, message: res.statusText || "Request failed" };
    throw new ApiError(res.status, e.code, e.message, e.details, e.requestId);
  }
  return body as T;
}

export interface Page<T> { data: T[]; meta: { page: number; pageSize: number; total: number; totalPages: number } }

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "VALIDATION_ERROR" && Array.isArray(e.details) && e.details.length) return `${e.message}: ${e.details.map((d: { path: string; message: string }) => `${d.path} ${d.message}`).join(", ")}`;
    return e.message;
  }
  return e instanceof Error ? e.message : "Something went wrong";
}
