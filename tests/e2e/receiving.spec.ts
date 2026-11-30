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
const REDMI_8_GTIN = "6941812798765"; // box barcode of RM-14C-8-256-GRN
const S24_GTIN = "8806095123456"; // box barcode of SM-S921-8-256-GRY
const WATCH_GTIN = "8806095654321"; // box barcode of SM-L310-44-GRN (serial number, no IMEI)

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
  await expect(page.getByRole("row", { name: /SM-A165-4-128-BLK/ })).toContainText(A16_IMEI_1);
  await scan(page, A16_IMEI_2); // the 2nd IMEI from the box, into the main scan box
  await expect(page.getByRole("row", { name: /SM-A165/ })).toHaveCount(1);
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
    await expect(page.getByLabel("Quantity for RM-14C-4-128-BLK")).toHaveValue(String(i + 1));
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
  await expect(page.getByLabel("Quantity for RM-14C-8-256-GRN")).toHaveValue("1");
  await scan(page, "9999999999994");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Quantity for RM-14C-8-256-GRN")).toHaveValue("2");
});

test("a whole carton can be received by typing the quantity", async ({ page }) => {
  await startSession(page);
  await scan(page, REDMI_8_GTIN);
  const qty = page.getByLabel("Quantity for RM-14C-8-256-GRN");
  await expect(qty).toHaveValue("1");
  await qty.fill("10");
  await page.getByLabel(/Unit cost/).fill("320");
  await page.getByLabel(/Unit cost/).blur();
  await confirm(page);
  await expect(page.getByRole("row", { name: /RM-14C-8-256-GRN/ }).getByLabel("On hand")).toHaveText("10");
});

test("an IMEI that doesn't match the box just scanned is refused", async ({ page }) => {
  await startSession(page);
  await scan(page, S24_GTIN);
  await expect(page.getByText(/Waiting for the IMEI or serial number/)).toBeVisible();
  await scan(page, makeImei("35012345", "100009")); // a Galaxy A16, not an S24
  await expect(page.getByRole("alert").filter({ hasText: "different model" })).toBeVisible();
  await expect(page.getByRole("row", { name: /SM-/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText(/Waiting for the IMEI or serial number/)).toHaveCount(0);

  await scan(page, S24_GTIN);
  await scan(page, makeImei("35098765", "100004"));
  await expect(page.getByRole("row", { name: /SM-S921-8-256-GRY/ })).toContainText(makeImei("35098765", "100004"));
});

test("a product tracked by serial number is received by its serial", async ({ page }) => {
  await startSession(page);
  await scan(page, WATCH_GTIN);
  await scan(page, "RFAW12345XY");
  await expect(page.getByRole("row", { name: /SM-L310-44-GRN/ })).toContainText("RFAW12345XY");
  await page.getByLabel(/Unit cost/).fill("780");
  await page.getByLabel(/Unit cost/).blur();
  await confirm(page);
  await expect(page.getByRole("row", { name: /SM-L310-44-GRN/ }).getByLabel("On hand")).toHaveText("1");
});
