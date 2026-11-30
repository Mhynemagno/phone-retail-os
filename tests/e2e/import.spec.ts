import { expect, test } from "@playwright/test";
import { makeImei } from "../support/imei";
import { login, resetDatabase } from "./demo";

test.describe.configure({ mode: "serial" });
test.afterAll(() => resetDatabase());

const PHONE_IMEI = makeImei("35777777", "000001");
const csv = (imei: string) =>
  [
    "Branch,SKU,Brand,Model,Tracking,Price,Qty,Unit cost,IMEI",
    "DXB-01,E2E-CASE,Fictional,Clear Case,quantity,39,7,12,",
    `DXB-02,E2E-PHONE,Fictional,Phone One,serialized,599,,450,${imei}`,
  ].join("\n");

async function upload(page: import("@playwright/test").Page, name: string, body: string | Buffer, mimeType = "text/csv") {
  await expect(page.getByLabel("Stock file (.xlsx or .csv)")).toBeEnabled();
  await page.getByLabel("Stock file (.xlsx or .csv)").setInputFiles({ name, mimeType, buffer: Buffer.isBuffer(body) ? body : Buffer.from(body) });
}

test("an owner checks a stock file, fixes it, and imports it as opening stock", async ({ page }) => {
  await login(page, "owner@demo.test");
  await page.goto("/settings/import");

  await upload(page, "stock.csv", csv("12345"));
  await expect(page.getByLabel("Column for Branch")).toHaveValue("branch_code");
  await expect(page.getByLabel("Column for Unit cost")).toHaveValue("unit_cost");
  await page.getByRole("button", { name: "Check file" }).click();
  const result = page.getByRole("region", { name: "Check result" });
  await expect(result.getByRole("alert")).toContainText("1 problem(s) found. Nothing was imported.");
  await expect(result.getByRole("row", { name: /^3 IMEI Not a valid IMEI/ })).toBeVisible();

  await upload(page, "stock.csv", csv(PHONE_IMEI));
  await page.getByRole("button", { name: "Check file" }).click();
  await expect(result).toContainText("New products: 2");
  await expect(result).toContainText("Units: 8");
  await page.getByRole("button", { name: "Import 2 rows" }).click();
  await expect(result.getByRole("status")).toContainText("Imported 2 rows as opening stock.");

  await page.goto("/b/DXB-01/inventory");
  await expect(page.getByRole("row", { name: /E2E-CASE/ }).getByLabel("On hand")).toHaveText("7");
  await page.goto("/b/DXB-02/inventory");
  await expect(page.getByRole("row", { name: /E2E-PHONE/ }).getByLabel("On hand")).toHaveText("1");
});

test("an Excel workbook imports too, with an IMEI stored as a number", async ({ page }) => {
  await login(page, "owner@demo.test");
  await page.goto("/settings/import");
  await expect(page.getByLabel("Stock file (.xlsx or .csv)")).toBeEnabled();
  await page.getByLabel("Stock file (.xlsx or .csv)").setInputFiles("tests/fixtures/opening-stock.xlsx");
  await page.getByRole("button", { name: "Check file" }).click();
  const result = page.getByRole("region", { name: "Check result" });
  await expect(result).toContainText("Phones (by IMEI): 1");
  await page.getByRole("button", { name: "Import 1 rows" }).click();
  await expect(result.getByRole("status")).toContainText("Imported 1 rows");
  await page.goto("/b/DXB-02/inventory");
  await expect(page.getByRole("row", { name: /XL-PHONE/ }).getByLabel("On hand")).toHaveText("1");
});

test("a salesperson can't import stock", async ({ page }) => {
  await login(page, "sales.deira@demo.test");
  await page.goto("/settings/import");
  await expect(page.getByText("We couldn't find that page")).toBeVisible();
});
