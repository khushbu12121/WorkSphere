import { expect, test } from "@playwright/test";
import { apiSession, login } from "./helpers";

const uniq = () => Math.random().toString(36).slice(2, 7).toUpperCase();

test("unauthenticated users are redirected to login", async ({ page }) => {
  await page.goto("/projects");
  await expect(page).toHaveURL(/\/login\?next=%2Fprojects/);
});

test("invalid credentials show a safe error", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("owner@acme.test");
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Invalid" })).toContainText("Invalid email or password");
});

test("owner sees a live dashboard built from real data", async ({ page }) => {
  await login(page, "owner@acme.test");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Olivia");
  for (const label of ["Total projects", "Active projects", "Completed tasks", "Pending tasks", "Overdue tasks"]) await expect(page.getByText(label)).toBeVisible();
  await expect(page.getByText("Workload distribution")).toBeVisible();
});

test("project manager creates a project and a task, then moves it across the board", async ({ page }) => {
  const key = "E" + uniq().slice(0, 4);
  await login(page, "pm@acme.test");
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await page.getByRole("button", { name: "New project" }).click();
  await page.getByLabel("Name").fill(`E2E Project ${key}`);
  await page.getByLabel("Key").fill(key);
  await page.getByRole("button", { name: "Create project" }).click();
  await page.waitForURL("**/projects/*");
  await expect(page.getByRole("heading", { name: `E2E Project ${key}` })).toBeVisible();

  await page.getByRole("button", { name: "New task" }).first().click();
  await page.getByLabel("Title").fill("Write the onboarding guide");
  await page.getByLabel("Priority").selectOption("HIGH");
  await page.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByText("Task created")).toBeVisible();
  const todo = page.getByRole("region", { name: "To do column" });
  await expect(todo).toContainText("Write the onboarding guide");

  await todo.getByRole("link", { name: "Write the onboarding guide" }).hover();
  await page.getByLabel("Move Write the onboarding guide to").selectOption("DONE");
  await expect(page.getByRole("region", { name: "Done column" })).toContainText("Write the onboarding guide");
  await page.reload();
  await expect(page.getByRole("region", { name: "Done column" })).toContainText("Write the onboarding guide");
  await expect(page.getByText("100%").first()).toBeVisible(); // progress updated by workflow rule
});

test("capstone: concurrent edits are detected — the second save is rejected, not silently applied", async ({ browser, request }) => {
  const pm = await apiSession(request, "pm@acme.test");
  const acme = pm.orgs.find((o) => o.name === "Acme Labs")!.id;
  const projects = await (await request.get("/api/v1/projects?search=WEB", { headers: pm.headers(acme) })).json();
  const created = await (await request.post("/api/v1/tasks", { headers: pm.headers(acme), data: { projectId: projects.data[0].id, title: `Conflict ${uniq()}` } })).json();
  const url = `/tasks/${created.data.id}`;

  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  await login(a, "pm@acme.test");
  await login(b, "owner@acme.test");
  await a.goto(url);
  await b.goto(url);
  await expect(a.getByLabel("Title")).toHaveValue(/Conflict/);
  await expect(b.getByLabel("Title")).toHaveValue(/Conflict/);

  await a.getByLabel("Title").fill("Renamed by PM");
  await b.getByLabel("Title").fill("Renamed by Owner");
  await a.getByRole("button", { name: "Save changes" }).click();
  await expect(a.getByText("Task saved")).toBeVisible();
  await b.getByRole("button", { name: "Save changes" }).click();
  await expect(b.getByRole("alert").filter({ hasText: "Someone else changed this task" })).toBeVisible();
  await expect(b.getByText("Your changes were")).toBeVisible();

  // Server state is the first writer's — nothing was overwritten
  const after = await (await request.get(`/api/v1/tasks/${created.data.id}`, { headers: pm.headers(acme) })).json();
  expect(after.data.title).toBe("Renamed by PM");
  // Resolve: keep my edits on top of latest, then save successfully
  await b.getByRole("button", { name: "Keep my edits on top of latest" }).click();
  await b.getByRole("button", { name: "Save changes" }).click();
  await expect(b.getByText("Task saved")).toBeVisible();
  await b.getByRole("tab", { name: "Activity history" }).click();
  await expect(b.getByText(/updated title → Renamed by Owner/)).toBeVisible();
  await expect(b.getByText(/updated title → Renamed by PM/)).toBeVisible();
  await ctxA.close();
  await ctxB.close();
});

test("auditor has a read-only experience", async ({ page }) => {
  await login(page, "auditor@acme.test");
  await expect(page.getByText("Read-only auditor access")).toBeVisible();
  await expect(page.getByRole("link", { name: "Workflows" })).toHaveCount(0);
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await expect(page.getByRole("button", { name: "New project" })).toHaveCount(0);
  await page.getByRole("link", { name: "Audit log" }).click();
  await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
  await expect(page.getByRole("table")).toContainText("auth.login");
});

test("team member does not see restricted areas", async ({ page }) => {
  await login(page, "dev1@acme.test");
  await expect(page.getByRole("link", { name: "Audit log" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Settings" })).toHaveCount(0);
  await page.goto("/audit");
  await expect(page.getByText("Audit log is restricted")).toBeVisible();
});

test("organization switching shows only the selected tenant's data", async ({ page }) => {
  await login(page, "pm@acme.test");
  await page.getByRole("button", { name: /Acme Labs/ }).click();
  await page.getByRole("option", { name: /Globex Corporation/ }).click();
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await expect(page.getByRole("heading", { name: "ERP Rollout" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Website Redesign" })).toHaveCount(0);
});

test("cross-tenant URL access is rejected", async ({ page, request }) => {
  const pm = await apiSession(request, "pm@acme.test");
  const acme = pm.orgs.find((o) => o.name === "Acme Labs")!.id;
  const t = await (await request.get("/api/v1/tasks?pageSize=1", { headers: pm.headers(acme) })).json();
  await login(page, "owner@globex.test");
  await page.goto(`/tasks/${t.data[0].id}`);
  await expect(page.getByText("Task not found")).toBeVisible();
});

test("real-time: a task created by a teammate appears without reloading", async ({ page, request }) => {
  await login(page, "dev1@acme.test");
  await page.goto("/tasks");
  await page.getByRole("button", { name: "Board" }).click();
  await page.getByLabel("Assignee").selectOption("");
  const pm = await apiSession(request, "pm@acme.test");
  const acme = pm.orgs.find((o) => o.name === "Acme Labs")!.id;
  const projects = await (await request.get("/api/v1/projects?search=WEB", { headers: pm.headers(acme) })).json();
  const title = `Realtime ${uniq()}`;
  await page.waitForTimeout(1000);
  await request.post("/api/v1/tasks", { headers: pm.headers(acme), data: { projectId: projects.data[0].id, title, assigneeId: undefined } });
  await expect(page.getByRole("link", { name: title })).toBeVisible({ timeout: 10_000 });
});
