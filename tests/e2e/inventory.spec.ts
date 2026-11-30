import { expect, test } from "@playwright/test";
import { login, resetDatabase } from "./demo";

// This file changes seed data; restore it for the next spec file.
test.afterAll(() => resetDatabase());

test("a salesperson sees their branch's stock", async ({ page }) => {
  await login(page, "sales.deira@demo.test");
  await page.goto("/b/DXB-01/inventory");
  await expect(page.getByRole("heading", { name: "Stock" })).toBeVisible();
  await expect(page.getByRole("row", { name: /RM-14C-4-128-BLK/ }).getByLabel("On hand")).toHaveText("12");
  await expect(page.getByRole("row", { name: /RM-14C-8-256-GRN/ }).getByLabel("On hand")).toHaveText("5");
});

test("the movement history shows the opening stock", async ({ page }) => {
  await login(page, "sales.deira@demo.test");
  await page.goto("/b/DXB-01/inventory/movements");
  await expect(page.getByRole("heading", { name: "Movement history" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Opening.*RM-14C-4-128-BLK/ })).toContainText("Demo opening stock");
});

test("another company never sees this company's stock", async ({ page }) => {
  await login(page, "owner@second.test");
  await page.goto("/b/DXB-01/inventory");
  await expect(page.getByRole("heading", { name: "Stock" })).toBeVisible();
  await expect(page.getByText("RM-14C-4-128-BLK")).toHaveCount(0);
});
