import request from "supertest";
import { createApp } from "../src/app";
import { seedDatabase, DEMO_PASSWORD } from "../src/db/seed";
import { setInlineRunner } from "../src/jobs/queue";
import { runInline } from "../src/jobs/processors";

setInlineRunner(runInline);
export const app = createApp();
export const api = () => request(app);
export type Seed = Awaited<ReturnType<typeof seedDatabase>>;

export async function freshSeed() {
  return seedDatabase();
}

export async function login(email: string, password = DEMO_PASSWORD) {
  const res = await api().post("/api/v1/auth/login").send({ email, password });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  const cookie = ([] as string[]).concat(res.headers["set-cookie"] ?? []).find((c) => c.startsWith("ws_refresh="));
  return { token: res.body.data.accessToken as string, user: res.body.data.user, cookie: cookie?.split(";")[0] };
}

/** Authenticated request builder scoped to an organization. */
export function as(token: string, orgId?: string) {
  const h = (r: request.Test) => {
    r.set("Authorization", `Bearer ${token}`);
    if (orgId) r.set("X-Org-Id", orgId);
    return r;
  };
  return {
    get: (u: string) => h(api().get(u)),
    post: (u: string) => h(api().post(u)),
    patch: (u: string) => h(api().patch(u)),
    delete: (u: string) => h(api().delete(u)),
  };
}
