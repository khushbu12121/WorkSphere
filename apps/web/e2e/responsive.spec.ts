import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("mobile layout: navigation drawer works", async ({ page }) => {
  await login(page, "owner@acme.test");
  await expect(page.getByRole("button", { name: "Open menu" })).toBeVisible();
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
});
