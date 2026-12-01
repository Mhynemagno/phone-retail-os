import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { login, resetDatabase } from "./demo";

test.describe.configure({ mode: "serial" });
test.afterAll(() => resetDatabase());

test("an owner sees who changed a price, before and after, and can export it", async ({ page }) => {
  await login(page, "owner@demo.test");
  await page.goto("/b/DXB-01/catalog?q=Redmi%20A3");
  await page.getByRole("link", { name: "Xiaomi Redmi A3" }).click();
  const edit = page.getByRole("form", { name: "Edit RM-A3-3-64-BLK" });
  await edit.getByLabel("Default price (all branches)").fill("289");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit.getByRole("status")).toHaveText("Saved.");

  await page.goto("/settings/audit");
  const filters = page.getByRole("form", { name: "Audit filters" });
  await filters.getByLabel("What").selectOption({ label: "Price changed" });
  await filters.getByRole("button", { name: "Apply" }).click();
  const row = page.getByRole("region", { name: "Audit log" }).getByRole("row", { name: /Price changed/ });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Omar Owner");
  await expect(row).toContainText("default_price: 299.00 → 289.00");

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download Audit log as CSV" }).click()]);
  expect(await readFile(await download.path(), "utf8")).toContain("default_price: 299.00 → 289.00");
});

test("a branch manager can't read the company audit log", async ({ page }) => {
  await login(page, "manager.deira@demo.test");
  await page.goto("/settings/audit");
  await expect(page.getByText("We couldn't find that page")).toBeVisible();
});
