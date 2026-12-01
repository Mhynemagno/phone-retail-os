import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { makeImei } from "../support/imei";
import { login, resetDatabase } from "./demo";

test.describe.configure({ mode: "serial" });
test.afterAll(() => resetDatabase());

const A05_IMEI = makeImei("35055555", "000002"); // a Galaxy A05 in stock at Deira (demo seed)

test("a POS sale shows up in Business Central and on the branch home", async ({ page }) => {
  await login(page, "sales.deira@demo.test");
  await page.goto("/b/DXB-01/pos");
  const input = page.getByLabel("Scan or type a code");
  await input.fill(A05_IMEI);
  await input.press("Enter");
  await expect(page.getByRole("row", { name: /SM-A055-4-64-BLK/ })).toContainText("AED 289.00");
  await page.getByRole("radio", { name: "Cash" }).click();
  await page.getByRole("button", { name: "Add payment" }).click();
  await page.getByRole("button", { name: "Complete sale" }).click();
  await expect(page).toHaveURL(/\/sales\/[0-9a-f-]{36}$/);

  await page.context().clearCookies();
  await login(page, "owner@demo.test");
  await page.getByRole("link", { name: /Business Central/ }).click();
  const kpis = page.getByRole("list", { name: "Sales summary" });
  await expect(kpis.getByRole("listitem").filter({ hasText: /^Net sales/ })).toContainText("AED 275.24"); // 289 incl. 5% VAT
  await expect(kpis.getByRole("listitem").filter({ hasText: "VAT collected" })).toContainText("AED 13.76");
  await expect(kpis.getByRole("listitem").filter({ hasText: "Gross profit" })).not.toContainText("—");
  const byBranch = page.getByRole("region", { name: "Sales by branch" });
  await expect(byBranch.getByRole("row", { name: /Deira/ })).toContainText("275.24");
  await expect(page.getByRole("region", { name: "Daily cash" }).getByRole("row", { name: /Deira/ })).toContainText("289.00");
  await expect(page.getByRole("status").filter({ hasText: "Stock check" })).toContainText("every balance agrees");

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download Sales by branch as CSV" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^sales-by-branch-.*\.csv$/);
  const csv = await readFile(await download.path(), "utf8");
  expect(csv).toContain("Branch,Sales,Units,Net sales");
  expect(csv).toContain("Deira,1,1,275.24");

  await page.goto("/b/DXB-01");
  await expect(page.getByRole("list", { name: "Today" }).getByRole("listitem").filter({ hasText: "Net sales today" })).toContainText("AED 275.24");
});

test("a branch manager sees only their branch; crafted filters are refused", async ({ page }) => {
  await login(page, "manager.deira@demo.test");
  await page.goto("/central");
  const rows = page.getByRole("region", { name: "Sales by branch" }).getByRole("row");
  await expect(rows).toHaveCount(2); // header + Deira
  await expect(rows.nth(1)).toContainText("Deira");
  await page.goto("/central?branch=0b6f1c1e-3c2d-4e5f-8a9b-0c1d2e3f4a5b");
  await expect(page.getByRole("alert").filter({ hasText: "can't see reports" })).toBeVisible();
  await page.goto("/central?from=2026-12-10&to=2026-12-01");
  await expect(page.getByRole("alert").filter({ hasText: "on or before" })).toBeVisible();
});

test("a salesperson can't open Business Central", async ({ page }) => {
  await login(page, "sales.deira@demo.test");
  await expect(page.getByRole("link", { name: "Business Central" })).toHaveCount(0);
  await page.goto("/central");
  await expect(page.getByText("We couldn't find that page")).toBeVisible();
});
