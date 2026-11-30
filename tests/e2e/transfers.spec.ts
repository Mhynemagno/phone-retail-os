import { expect, test, type Page } from "@playwright/test";
import { makeImei } from "../support/imei";
import { login, resetDatabase } from "./demo";

test.afterAll(() => resetDatabase());

const A05_IMEI = makeImei("35055555", "000003"); // the second Galaxy A05 at Deira (demo seed)

async function scan(page: Page, code: string) {
  const input = page.getByLabel("Scan or type a code");
  await input.fill(code);
  await input.press("Enter");
}

const onHand = (page: Page, sku: string) => page.getByRole("row", { name: new RegExp(sku) }).getByLabel("On hand");

test("scenario 7: stock in transit is sellable nowhere until it is received", async ({ page, browser }) => {
  // Deira sends 3 Redmi 14C and 1 Galaxy A05 to Al Barsha.
  await login(page, "manager.deira@demo.test");
  await page.goto("/b/DXB-01/transfers/new");
  await page.getByRole("radiogroup", { name: "From" }).getByRole("radio", { name: "Deira" }).click();
  await page.getByRole("radiogroup", { name: "To" }).getByRole("radio", { name: "Al Barsha" }).click();
  await page.getByLabel("Quantity of RM-14C-4-128-BLK").fill("3");
  await page.getByLabel("Quantity of SM-A055-4-64-BLK").fill("1");
  await page.getByRole("button", { name: "Request transfer" }).click();
  await expect(page).toHaveURL(/\/b\/DXB-01\/transfers\/[0-9a-f-]{36}$/);
  const transferPath = new URL(page.url()).pathname.replace("/b/DXB-01/", "");
  const status = page.getByRole("status", { name: "Transfer status" });
  await expect(status).toHaveText("Requested");

  await page.getByRole("button", { name: "Approve" }).click();
  await expect(status).toHaveText("Approved");
  await scan(page, A05_IMEI);
  await expect(page.getByRole("list", { name: "Phones to send" })).toContainText(A05_IMEI);
  await page.getByRole("button", { name: "Dispatch" }).click();
  await expect(status).toHaveText("In transit");

  await page.goto("/b/DXB-01/inventory");
  await expect(onHand(page, "RM-14C-4-128-BLK")).toHaveText("9");
  await expect(onHand(page, "SM-A055-4-64-BLK")).toHaveText("1");

  // Al Barsha: nothing there until received.
  const barsha = await (await browser.newContext()).newPage();
  await login(barsha, "clerk.barsha@demo.test");
  await barsha.goto("/b/DXB-02/inventory");
  await expect(onHand(barsha, "RM-14C-4-128-BLK")).toHaveText("4");
  await expect(barsha.getByRole("row", { name: /SM-A055-4-64-BLK/ })).toHaveCount(0);

  await barsha.goto(`/b/DXB-02/${transferPath}`);
  const bStatus = barsha.getByRole("status", { name: "Transfer status" });
  await expect(bStatus).toHaveText("In transit");
  await barsha.getByLabel("Receive quantity for RM-14C-4-128-BLK").fill("2");
  await scan(barsha, A05_IMEI);
  await expect(barsha.getByRole("list", { name: "Phones received" })).toContainText(A05_IMEI);
  await barsha.getByRole("button", { name: "Confirm received" }).click();
  await expect(bStatus).toHaveText("Partially received");
  await barsha.goto("/b/DXB-02/inventory");
  await expect(onHand(barsha, "RM-14C-4-128-BLK")).toHaveText("6");
  await expect(onHand(barsha, "SM-A055-4-64-BLK")).toHaveText("1");

  await barsha.goto(`/b/DXB-02/${transferPath}`);
  await barsha.getByLabel("Receive quantity for RM-14C-4-128-BLK").fill("1");
  await barsha.getByRole("button", { name: "Confirm received" }).click();
  await expect(bStatus).toHaveText("Received");
  await barsha.goto("/b/DXB-02/transfers");
  await expect(barsha.getByRole("row", { name: /Deira/ })).toContainText("Received");
});
