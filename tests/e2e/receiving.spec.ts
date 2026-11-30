import { expect, test, type Page } from "@playwright/test";
import { makeImei } from "../support/imei";
import { login, resetDatabase } from "./demo";

// Serial: scenario 1's phone is re-scanned by the duplicate test.
test.describe.configure({ mode: "serial" });
test.afterAll(() => resetDatabase());

const S24_IMEI = makeImei("35098765", "100001"); // TAC maps to Galaxy S24 (one variant)
const A16_IMEI_1 = makeImei("35012345", "100002"); // TAC maps to Galaxy A16 (two variants)
const A16_IMEI_2 = makeImei("35012345", "100003");
const REDMI_GTIN = "6941812712345"; // box barcode of RM-14C-4-128-BLK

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

async function confirm(page: Page) {
  await page.getByRole("button", { name: "Confirm receipt" }).click();
  await expect(page).toHaveURL(/\/b\/DXB-02\/inventory$/);
}

test.beforeEach(async ({ page }) => {
  await login(page, "clerk.barsha@demo.test");
});

test("scenario 1: receive a Samsung by IMEI", async ({ page }) => {
  await startSession(page);
  await scan(page, S24_IMEI);
  await expect(page.getByRole("row", { name: /SM-S921-8-256-GRY/ })).toContainText(S24_IMEI);
  await page.getByLabel(/Unit cost/).fill("2400");
  await page.getByLabel(/Unit cost/).blur();
  await confirm(page);
  await expect(page.getByRole("row", { name: /SM-S921-8-256-GRY/ }).getByLabel("On hand")).toHaveText("1");
});

test("a phone already in stock is rejected", async ({ page }) => {
  await startSession(page);
  await scan(page, S24_IMEI);
  await expect(page.getByRole("alert").filter({ hasText: "Already in stock" })).toBeVisible();
  await expect(page.getByRole("row", { name: /SM-S921/ })).toHaveCount(0);
});

test("scenario 2: a dual-SIM phone is one device with two IMEIs", async ({ page }) => {
  await startSession(page);
  await scan(page, A16_IMEI_1);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Which product is this?");
  await dialog.getByRole("radio", { name: /SM-A165-4-128-BLK/ }).click();
  await dialog.getByRole("button", { name: "Add" }).click();
  const second = page.getByLabel(/Second IMEI/);
  await second.fill(A16_IMEI_2);
  await second.press("Enter");
  const row = page.getByRole("row", { name: /SM-A165-4-128-BLK/ });
  await expect(row).toContainText(A16_IMEI_1);
  await expect(row).toContainText(A16_IMEI_2);
  await page.getByLabel(/Unit cost/).fill("520");
  await page.getByLabel(/Unit cost/).blur();
  await confirm(page);
  await expect(page.getByRole("row", { name: /SM-A165-4-128-BLK/ }).getByLabel("On hand")).toHaveText("1");
});

test("scenario 3: three scans of a quantity product add three units", async ({ page }) => {
  await startSession(page);
  for (let i = 0; i < 3; i++) {
    await scan(page, REDMI_GTIN);
    await expect(page.getByRole("row", { name: /RM-14C-4-128-BLK/ }).getByLabel("Quantity")).toHaveText(String(i + 1));
  }
  await page.getByLabel(/Unit cost/).fill("230");
  await page.getByLabel(/Unit cost/).blur();
  await confirm(page);
  await expect(page.getByRole("row", { name: /RM-14C-4-128-BLK/ }).getByLabel("On hand")).toHaveText("7"); // 4 + 3
});

test("an unknown barcode is mapped once and then recognised", async ({ page }) => {
  await startSession(page);
  await scan(page, "9999999999994");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("We don't know this code yet");
  await dialog.getByRole("radio", { name: /RM-14C-8-256-GRN/ }).click();
  await dialog.getByRole("checkbox", { name: /Remember this code/ }).click();
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("row", { name: /RM-14C-8-256-GRN/ }).getByLabel("Quantity")).toHaveText("1");
  await scan(page, "9999999999994");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("row", { name: /RM-14C-8-256-GRN/ }).getByLabel("Quantity")).toHaveText("2");
});
