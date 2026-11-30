import { expect, test } from "@playwright/test";
import { makeImei } from "../support/imei";
import { login, resetDatabase } from "./demo";

test.describe.configure({ mode: "serial" });
test.afterAll(() => resetDatabase());

const A05_IMEI = makeImei("35055555", "000001"); // a Galaxy A05 in stock at Deira (demo seed)
let receiptUrl = "";

async function scan(page: import("@playwright/test").Page, code: string) {
  const input = page.getByLabel("Scan or type a code");
  await input.fill(code);
  await input.press("Enter");
}

test("scenario 6: a discounted Tabby sale with VAT is recorded exactly once", async ({ page }) => {
  await login(page, "sales.deira@demo.test");
  await page.goto("/b/DXB-01/pos");
  await scan(page, A05_IMEI);
  const line = page.getByRole("row", { name: /SM-A055-4-64-BLK/ });
  await expect(line).toContainText("AED 289.00");
  await expect(line).toContainText(A05_IMEI);

  const discount = page.getByLabel("Discount for SM-A055-4-64-BLK");
  await discount.fill("50");
  await discount.blur();
  await expect(discount).toHaveValue("14.45"); // a salesperson may give up to 5%
  await expect(line).toContainText("max AED 14.45");
  await discount.fill("10");
  await discount.blur();

  const totals = page.getByRole("region", { name: "Totals" });
  await expect(totals).toContainText("AED 279.00");
  await expect(totals).toContainText("AED 13.29");

  await page.getByRole("radio", { name: "Tabby" }).click();
  await expect(page.getByLabel("Amount")).toHaveValue("279.00");
  await page.getByLabel("Reference").fill("TBY-1001");
  await page.getByRole("button", { name: "Add payment" }).click();
  await page.getByRole("button", { name: "Complete sale" }).click();

  await expect(page).toHaveURL(/\/b\/DXB-01\/sales\/[0-9a-f-]{36}$/);
  receiptUrl = page.url();
  const receipt = page.getByRole("main");
  for (const text of ["AED 279.00", "AED 13.29", "AED 10.00", "Tabby", "TBY-1001", "Recorded", A05_IMEI]) {
    await expect(receipt).toContainText(text);
  }

  await page.goto("/b/DXB-01/inventory");
  await expect(page.getByRole("row", { name: /SM-A055-4-64-BLK/ }).getByLabel("On hand")).toHaveText("1");
  await page.goto("/b/DXB-01/inventory/movements");
  await expect(page.getByRole("row", { name: /Sale.*SM-A055-4-64-BLK/ })).toHaveCount(1);
  await page.goto("/b/DXB-01/sales");
  await expect(page.getByRole("row", { name: /AED 279\.00/ })).toHaveCount(1);

  await page.goto("/b/DXB-01/pos");
  await scan(page, A05_IMEI);
  await expect(page.getByRole("alert").filter({ hasText: "isn't in stock" })).toBeVisible();
});

test("a salesperson from another branch can't open the receipt", async ({ page }) => {
  await login(page, "sales.sharjah@demo.test");
  await page.goto(receiptUrl);
  await expect(page.getByText("We couldn't find that page")).toBeVisible();
});
