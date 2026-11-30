import { expect, test } from "@playwright/test";
import { makeImei } from "../support/imei";
import { login, resetDatabase } from "./demo";

test.describe.configure({ mode: "serial" });
test.afterAll(() => resetDatabase());

const SOLD = makeImei("35055555", "000001");
const IN_STOCK = makeImei("35055555", "000003");

test("a sold phone's history opens from the receipt, without its cost for a salesperson", async ({ page }) => {
  await login(page, "sales.deira@demo.test");
  await page.goto("/b/DXB-01/pos");
  const input = page.getByLabel("Scan or type a code");
  await input.fill(SOLD);
  await input.press("Enter");
  await page.getByRole("radio", { name: "Cash" }).click();
  await page.getByRole("button", { name: "Add payment" }).click();
  await page.getByRole("button", { name: "Complete sale" }).click();
  await expect(page).toHaveURL(/\/sales\/[0-9a-f-]{36}$/);
  const receipt = page.url();

  await page.getByRole("link", { name: new RegExp(SOLD) }).click();
  await expect(page.getByRole("heading", { name: "Samsung Galaxy A05" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Sold");
  await expect(page.getByRole("main")).not.toContainText("Cost");
  const history = page.getByRole("region", { name: "History" });
  await expect(history.getByRole("row", { name: /Opening stock/ })).toBeVisible();
  await history.getByRole("row", { name: /Sold/ }).getByRole("link", { name: "Sale" }).click();
  await expect(page).toHaveURL(receipt);
});

test("an owner finds a phone by IMEI and sees its cost", async ({ page }) => {
  await login(page, "owner@demo.test");
  await page.goto("/b/DXB-01/inventory");
  await page.getByLabel("Find a phone").fill(IN_STOCK);
  await page.getByLabel("Find a phone").press("Enter");
  await expect(page).toHaveURL(/\/b\/DXB-01\/devices\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("main")).toContainText("In stock");
  await expect(page.getByRole("main")).toContainText("Deira");
  await expect(page.getByRole("main")).toContainText(/Cost\s*AED/);
});

test("staff at another branch can't find or open a Deira phone", async ({ page }) => {
  await login(page, "clerk.barsha@demo.test");
  await page.goto(`/b/DXB-02/devices?imei=${IN_STOCK}`);
  await expect(page.getByRole("alert").filter({ hasText: "No phone with that IMEI" })).toContainText("in the branches you can see.");
});
