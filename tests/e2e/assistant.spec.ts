import { expect, test } from "@playwright/test";
import { login } from "./demo";

test("scenario 4: AED 300 for browsing shows in-stock phones at the right prices", async ({ page }) => {
  await login(page, "sales.deira@demo.test");
  await page.goto("/b/DXB-01/assistant");
  await page.getByLabel("Budget (AED)").fill("300");
  await page.getByRole("radio", { name: /Browsing/ }).click();
  await page.getByRole("button", { name: "Find phones" }).click();

  const results = page.getByRole("list", { name: "Recommendations" });
  await expect(results.getByRole("article", { name: /Galaxy A05/ })).toContainText("AED 289");
  await expect(results.getByRole("article", { name: /Redmi A3/ })).toContainText("AED 299");
  await expect(results.getByRole("article", { name: /Redmi 14C/ })).toContainText("AED 299"); // Deira price, normally 349
  await expect(results.getByRole("article", { name: /Nokia C32/ })).toHaveCount(0); // out of stock
  await expect(results.getByRole("article", { name: /Galaxy S24|iPhone/ })).toHaveCount(0); // over budget
  await expect(results.getByRole("article").first()).toContainText("in stock");
  await expect(results.getByRole("article").first()).toContainText("Why it fits");
});

test("an invalid budget shows a clear error", async ({ page }) => {
  await login(page, "sales.deira@demo.test");
  await page.goto("/b/DXB-01/assistant?budget=-5&usage=browsing");
  await expect(page.getByRole("alert").filter({ hasText: "Enter a budget" })).toBeVisible();
});

test("staff without the assistant permission can't open it", async ({ page }) => {
  await login(page, "clerk.barsha@demo.test");
  await page.goto("/b/DXB-02/assistant");
  await expect(page.getByText("We couldn't find that page")).toBeVisible();
});
