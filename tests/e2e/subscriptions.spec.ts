import { expect, type Page, test } from "@playwright/test";
import { login, resetDatabase } from "./demo";

test.describe.configure({ mode: "serial" });
test.afterAll(() => resetDatabase());

const dubaiDate = (offsetDays: number) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date(Date.now() + offsetDays * 86_400_000));

async function setSubscription(page: Page, values: { plan?: string; paidUntil: string; trialEnds?: string }) {
  await login(page, "platform@demo.test");
  await expect(page).toHaveURL(/\/platform$/);
  const form = page.getByRole("form", { name: "Subscription for Second Phones Trading" });
  if (values.plan) await form.getByLabel("Plan").selectOption({ label: values.plan });
  await form.getByLabel("Paid until").fill(values.paidUntil);
  await form.getByLabel("Trial ends").fill(values.trialEnds ?? "");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("status")).toHaveText("Saved.");
  await page.context().clearCookies();
}

test("a lapsed company is fully blocked until the platform admin records a payment", async ({ page }) => {
  await setSubscription(page, { paidUntil: dubaiDate(-1) });

  await login(page, "owner@second.test");
  await expect(page).toHaveURL(/\/billing$/);
  await expect(page.getByRole("main")).toContainText("Your subscription has ended");
  await expect(page.getByRole("main")).toContainText("Starter");
  await page.goto("/b/DXB-01/inventory");
  await expect(page).toHaveURL(/\/billing$/);
  await page.context().clearCookies();

  await login(page, "sales@second.test");
  await expect(page.getByRole("main")).toContainText("Second Phones Trading's subscription has ended");
  await expect(page.getByRole("main")).toContainText("Ask your company owner");
  await page.context().clearCookies();

  await setSubscription(page, { paidUntil: "2099-12-31" });
  await login(page, "owner@second.test");
  await expect(page).toHaveURL(/\/b\/DXB-01$/);
});

test("a Starter company can't add a second branch until it upgrades", async ({ page }) => {
  await login(page, "owner@second.test");
  await page.goto("/settings/branches");
  await expect(page.getByRole("main")).toContainText("1 of 1 branches on the Starter plan");
  const form = page.getByRole("form", { name: "Add a branch" });
  await form.getByLabel("Branch name").fill("Bur Dubai");
  await form.getByLabel("Branch code").fill("DXB-02");
  await form.getByRole("button", { name: "Add branch" }).click();
  await expect(form.getByRole("alert")).toContainText("plan's limit is reached");
  await page.context().clearCookies();

  await setSubscription(page, { plan: "Growth", paidUntil: "2099-12-31" });
  await login(page, "owner@second.test");
  await page.goto("/settings/branches");
  await form.getByLabel("Branch name").fill("Bur Dubai");
  await form.getByLabel("Branch code").fill("dxb-02");
  await form.getByRole("button", { name: "Add branch" }).click();
  await expect(page.getByRole("list", { name: "Branches" })).toContainText("DXB-02");
  await expect(page.getByRole("main")).toContainText("2 of 5 branches on the Growth plan");
});

test("owners see a reminder in the last week of their trial", async ({ page }) => {
  await setSubscription(page, { paidUntil: "", trialEnds: dubaiDate(3) });
  await login(page, "owner@second.test");
  await page.goto("/b/DXB-01");
  await expect(page.getByRole("status").filter({ hasText: "free trial ends" })).toContainText(/ends in [34] days/);
});

test("company owners can't open the platform admin page", async ({ page }) => {
  await login(page, "owner@demo.test");
  await page.goto("/platform");
  await expect(page.getByText("We couldn't find that page")).toBeVisible();
});
