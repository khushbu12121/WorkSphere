import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, errorMessage, tokenStore } from "@/lib/api";

const json = (status: number, body: unknown) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("api client", () => {
  afterEach(() => { vi.restoreAllMocks(); tokenStore.set(null); tokenStore.setOrg(null); });

  it("sends bearer token and X-Org-Id, builds query strings", async () => {
    tokenStore.set("tok"); tokenStore.setOrg("org-1");
    const f = vi.spyOn(globalThis, "fetch").mockResolvedValue(json(200, { data: [] }));
    await api("/tasks", { query: { status: "TODO", search: "", page: 2 } });
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/tasks?status=TODO&page=2");
    const h = new Headers(init.headers);
    expect(h.get("Authorization")).toBe("Bearer tok");
    expect(h.get("X-Org-Id")).toBe("org-1");
  });

  it("on 401 refreshes once (single flight) and retries the request", async () => {
    tokenStore.set("expired");
    const f = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json(401, { error: { code: "UNAUTHORIZED", message: "expired" } }))
      .mockResolvedValueOnce(json(200, { data: { accessToken: "fresh" } }))
      .mockResolvedValueOnce(json(200, { data: { ok: true } }));
    const r = await api<{ data: { ok: boolean } }>("/me");
    expect(r.data.ok).toBe(true);
    expect(f.mock.calls[1][0]).toBe("/api/v1/auth/refresh");
    expect(new Headers((f.mock.calls[2][1] as RequestInit).headers).get("Authorization")).toBe("Bearer fresh");
  });

  it("raises a typed ApiError with code, details and request id", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json(409, { error: { code: "STALE_UPDATE", message: "changed", details: { currentVersion: 4 }, requestId: "r1" } }));
    const e = await api("/tasks/x", { method: "PATCH", body: { version: 3 } }).catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ status: 409, code: "STALE_UPDATE", details: { currentVersion: 4 }, requestId: "r1" });
  });

  it("formats validation errors for humans", () => {
    const e = new ApiError(422, "VALIDATION_ERROR", "Request validation failed", [{ path: "title", message: "Required" }]);
    expect(errorMessage(e)).toBe("Request validation failed: title Required");
  });
});
