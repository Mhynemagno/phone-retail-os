import { expect, test } from "@playwright/test";
import { DEMO_PASSWORD, login, resetDatabase } from "./demo";

test.describe.configure({ mode: "serial" });
test.afterAll(() => resetDatabase());

async function fillSignup(page: import("@playwright/test").Page, email: string) {
  await page.goto("/login");
  await page.getByRole("link", { name: "Create a company account" }).click();
  await page.getByLabel("Company name").fill("Gulf Gadgets LLC");
  await page.getByLabel("Your name").fill("Ghada Gadget");
  await page.getByLabel("First branch name").fill("Karama");
  await page.getByLabel("Branch code").fill("krm-01");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Create company" }).click();
}

test("a retailer signs up their own company and becomes its Owner", async ({ page }) => {
  await fillSignup(page, "ghada@gulfgadgets.test");
  await expect(page).toHaveURL(/\/b\/KRM-01$/);
  const header = page.getByRole("banner");
  await expect(header).toContainText("Gulf Gadgets LLC");
  await expect(header).toContainText("Karama");
  await expect(header).toContainText("Owner");
  const nav = page.getByRole("navigation", { name: "Main" });
  for (const link of ["Staff", "Roles", "Business Central"]) await expect(nav.getByRole("link", { name: link })).toBeVisible();

  await page.goto("/b/KRM-01/inventory");
  await expect(page.getByRole("main")).not.toContainText("SM-A055"); // nothing of the demo company
  await page.goto("/b/DXB-01");
  await expect(page.getByText("We couldn't find that page")).toBeVisible();

  await page.context().clearCookies();
  await login(page, "ghada@gulfgadgets.test");
  await expect(page).toHaveURL(/\/b\/KRM-01$/);
});

test("signing up with an email that already has an account changes nothing", async ({ page }) => {
  await fillSignup(page, "owner@demo.test");
  await expect(page.getByRole("alert").filter({ hasText: "couldn't create that account" })).toBeVisible();
  await page.goto("/login");
  await login(page, "owner@demo.test");
  await expect(page.getByRole("list", { name: "Branches" })).toContainText("Deira");
});
