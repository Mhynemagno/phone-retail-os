import { expect, test, type Page } from "@playwright/test";
import { makeImei } from "../support/imei";
import { MOCK_IMEI_PORT } from "../support/mock-imei-provider";
import { login, resetDatabase } from "./demo";

test.describe.configure({ mode: "serial" });
test.afterAll(() => resetDatabase());

async function startSession(page: Page) {
  await page.goto("/b/DXB-02/inventory/receive");
  await page.getByLabel("Supplier").fill("Gulf Distribution");
  await page.getByRole("button", { name: "Start receiving" }).click();
  await expect(page.getByLabel("Scan or type a code")).toBeFocused();
}
async function scan(page: Page, code: string) {
  const input = page.getByLabel("Scan or type a code");
  await input.fill(code);
  await input.press("Enter");
}

test.beforeEach(async ({ page }) => {
  await login(page, "clerk.barsha@demo.test");
  await startSession(page);
});

test("an unknown phone is identified by the outside database and its product pre-selected", async ({ page }) => {
  await scan(page, makeImei("35999904", "000001"));
  const dialog = page.getByRole("dialog", { name: "We don't know this code yet" });
  await expect(dialog.getByRole("status")).toContainText("Looks like Samsung Galaxy A05 (from HiCellTek)");
  await expect(dialog.getByRole("radio", { name: /Galaxy A05/ })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: "Remember this code for next time" })).toBeChecked();
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("row", { name: /SM-A055-4-64-BLK/ })).toBeVisible();

  // The demo A05 is dual-SIM: its 2nd IMEI attaches to the same phone. The next phone of this model is then
  // recognised from the remembered prefix, without asking anyone and without another outside lookup.
  await scan(page, makeImei("35999904", "000002"));
  await scan(page, makeImei("35999904", "000005"));
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("row", { name: /SM-A055-4-64-BLK/ })).toHaveCount(2);
});

test("a model with several SKUs is listed first; staff who cannot add products are told to ask a manager", async ({ page }) => {
  await scan(page, makeImei("35999902", "000003"));
  const dialog = page.getByRole("dialog", { name: "We don't know this code yet" });
  await expect(dialog.getByRole("status")).toContainText("Looks like Samsung Galaxy A16 5G");
  await expect(dialog.getByRole("radio").first()).toHaveAccessibleName(/Galaxy A16/);
  await expect(dialog.getByRole("button", { name: "Add" })).toBeDisabled(); // two SKUs: staff choose
  await page.keyboard.press("Escape");

  await scan(page, makeImei("35999903", "000004"));
  await expect(dialog.getByRole("status")).toContainText("Looks like Fictional Nova 9");
  await expect(dialog.getByRole("status")).toContainText("ask a manager to add it"); // a stock clerk can't add products
});

test("a manager is taken to the catalog with the new model pre-filled", async ({ page }) => {
  await page.context().clearCookies();
  await login(page, "area.dubai@demo.test");
  await startSession(page);
  await scan(page, makeImei("35999903", "000006"));
  const dialog = page.getByRole("dialog", { name: "We don't know this code yet" });
  await dialog.getByRole("link", { name: "Not in your catalog yet: add it" }).click();
  await expect(page).toHaveURL(/\/b\/DXB-02\/catalog\?/);
  const form = page.getByRole("form", { name: "New model" });
  await expect(form.getByLabel("Brand")).toHaveValue("Fictional");
  await expect(form.getByLabel("Model")).toHaveValue("Nova 9");
});

test("a phone in the free phone-model list is identified without asking the outside database", async ({ page }) => {
  await scan(page, makeImei("35999905", "000008"));
  const dialog = page.getByRole("dialog", { name: "We don't know this code yet" });
  await expect(dialog.getByRole("status")).toContainText("Looks like Samsung Galaxy A05 (from the open phone list)");
  await expect(dialog.getByRole("radio", { name: /Galaxy A05/ })).toBeChecked();
});

test("only 8-digit TACs ever left the app, and none the free list knows", async () => {
  const queries = (await (await fetch(`http://127.0.0.1:${MOCK_IMEI_PORT}/__queries`)).json()) as string[];
  expect(queries.length).toBeGreaterThan(0);
  for (const q of queries) expect(q).toMatch(/^\d{8}$/);
  expect(queries).not.toContain("35999905");
});
