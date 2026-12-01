import { expect, type Page, test } from "@playwright/test";
import { makeImei } from "../support/imei";
import { login, resetDatabase } from "./demo";

test.describe.configure({ mode: "serial" });
test.afterAll(() => resetDatabase());

async function sellA05(page: Page, serial: string, expectMethod?: string): Promise<string> {
  await page.goto("/b/DXB-01/pos");
  const input = page.getByLabel("Scan or type a code");
  await input.fill(makeImei("35055555", serial));
  await input.press("Enter");
  await expect(page.getByRole("row", { name: /SM-A055-4-64-BLK/ })).toContainText("AED 289.00");
  if (expectMethod) await expect(page.getByRole("radio", { name: expectMethod })).toBeVisible();
  await page.getByRole("radio", { name: "Cash" }).click();
  await page.getByRole("button", { name: "Add payment" }).click();
  await page.getByRole("button", { name: "Complete sale" }).click();
  await expect(page).toHaveURL(/\/sales\/[0-9a-f-]{36}$/);
  return page.url();
}

test("a VAT change applies to new sales only, and new payment methods reach the till", async ({ page }) => {
  await login(page, "sales.deira@demo.test");
  const before = await sellA05(page, "000001");
  await expect(page.getByRole("main")).toContainText("AED 13.76"); // 5% VAT inside 289
  await page.context().clearCookies();

  await login(page, "owner@demo.test");
  await page.goto("/settings/company");
  const company = page.getByRole("form", { name: "Company" });
  await company.getByLabel("VAT rate (%)").fill("0");
  await company.getByRole("button", { name: "Save" }).click();
  await expect(company.getByRole("status")).toHaveText("Saved.");
  const added = page.getByRole("form", { name: "New payment method" });
  await added.getByLabel("Code").fill("apple_pay");
  await added.getByLabel("Name").fill("Apple Pay");
  await added.getByLabel("Fee (%)").fill("1.5");
  await added.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("form", { name: "Payment method Apple Pay" })).toBeVisible();
  await page.context().clearCookies();

  await login(page, "sales.deira@demo.test");
  await sellA05(page, "000003", "Apple Pay"); // the second A05 (each has two IMEIs)
  await expect(page.getByRole("main")).toContainText("AED 0.00"); // no VAT on the new sale
  await page.goto(before);
  await expect(page.getByRole("main")).toContainText("AED 13.76"); // the old receipt is unchanged
});

test("the last payment method can't be switched off", async ({ page }) => {
  await login(page, "owner@second.test");
  await page.goto("/settings/company");
  for (const name of ["Card", "Tabby", "Tamara"]) {
    const form = page.getByRole("form", { name: `Payment method ${name}` });
    await form.getByLabel("Offered at the till").uncheck();
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form.getByRole("status")).toHaveText("Saved.");
  }
  const cash = page.getByRole("form", { name: "Payment method Cash" });
  await cash.getByLabel("Offered at the till").uncheck();
  await cash.getByRole("button", { name: "Save" }).click();
  await expect(cash.getByRole("alert")).toHaveText("Keep at least one payment method active.");
});

test("only people with company settings access can open them", async ({ page }) => {
  await login(page, "manager.deira@demo.test");
  await page.goto("/settings/company");
  await expect(page.getByText("We couldn't find that page")).toBeVisible();
});
