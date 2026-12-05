import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const PASSWORD = "Password123!";

export async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/dashboard");
}

/** Direct API session (used to look up ids / create fixtures, not to bypass what is being tested). */
export async function apiSession(request: APIRequestContext, email: string) {
  const r = await request.post("/api/v1/auth/login", { data: { email, password: PASSWORD } });
  expect(r.ok()).toBeTruthy();
  const token = (await r.json()).data.accessToken as string;
  const me = await (await request.get("/api/v1/me", { headers: { Authorization: `Bearer ${token}` } })).json();
  const orgs = me.data.organizations as Array<{ id: string; name: string }>;
  const call = (orgId: string) => ({ Authorization: `Bearer ${token}`, "X-Org-Id": orgId });
  return { token, orgs, headers: call };
}
