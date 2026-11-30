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

test("scenario 5: compare two phones and see their trade-offs", async ({ page }) => {
  await login(page, "sales.deira@demo.test");
  await page.goto("/b/DXB-01/assistant?budget=300&usage=browsing");
  const results = page.getByRole("list", { name: "Recommendations" });
  await results.getByRole("article", { name: /Galaxy A05/ }).getByRole("checkbox", { name: /Compare/ }).click();
  await results.getByRole("article", { name: /Redmi A3/ }).getByRole("checkbox", { name: /Compare/ }).click();
  await page.getByRole("button", { name: "Compare selected" }).click();

  await expect(page).toHaveURL(/\/b\/DXB-01\/compare\?/);
  const table = page.getByRole("table");
  await expect(table.getByRole("columnheader", { name: /Galaxy A05/ })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: /Redmi A3/ })).toBeVisible();
  await expect(table.getByRole("row", { name: /Price/ })).toContainText("AED 289");
  await expect(table.getByRole("row", { name: /Price/ })).toContainText("AED 299");
  await expect(table.getByRole("row", { name: /Battery capacity/ })).toContainText("5,000 mAh");
  await expect(page.getByRole("region", { name: "Verdict" })).toContainText(/browsing/i);
  await expect(table.getByRole("row", { name: /megapixel/i })).toHaveCount(0); // never compared on megapixels
});

test("a crafted comparison link only shows phones this branch can sell", async ({ page }) => {
  await login(page, "sales.deira@demo.test");
  // A random id (e.g. another company's phone) and one real Deira phone.
  await page.goto("/b/DXB-01/assistant?budget=300&usage=browsing");
  const id = await page
    .getByRole("list", { name: "Recommendations" })
    .getByRole("article", { name: /Redmi A3/ })
    .getByRole("checkbox", { name: /Compare/ })
    .evaluate((el) => el.parentElement?.querySelector("input")?.value ?? el.getAttribute("value"));
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  await page.goto(`/b/DXB-01/compare?ids=${id}&ids=00000000-0000-4000-8000-000000000000`);
  await expect(page.getByText("Choose 2 or 3 phones to compare")).toBeVisible();
});
