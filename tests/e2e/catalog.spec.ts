import { expect, type Page, test } from "@playwright/test";
import { login, resetDatabase } from "./demo";

test.describe.configure({ mode: "serial" });
test.afterAll(() => resetDatabase());

async function assistant(page: Page) {
  await page.goto("/b/DXB-01/assistant?budget=300&usage=browsing");
  return page.getByRole("list", { name: "Recommendations" });
}

test("a manager adds a model and SKU; the owner verifies its specs", async ({ page }) => {
  await login(page, "manager.deira@demo.test");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Catalog" }).click();
  const newModel = page.getByRole("form", { name: "New model" });
  await newModel.getByLabel("Brand").fill("Fictional");
  await newModel.getByLabel("Model").fill("Nova 5");
  await newModel.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Fictional Nova 5" })).toBeVisible();

  const sku = page.getByRole("form", { name: "New SKU" });
  await sku.getByLabel("SKU").fill("NOVA5-8-256-BLU");
  await sku.getByLabel("RAM (GB)").fill("8");
  await sku.getByLabel("Storage (GB)").fill("256");
  await sku.getByLabel("Colour").fill("Blue");
  await sku.getByLabel("IMEIs per phone").selectOption("2");
  await sku.getByLabel("Price (AED, incl. VAT)").fill("999");
  await sku.getByRole("button", { name: "Save" }).click();
  const row = page.getByRole("row", { name: /NOVA5-8-256-BLU/ });
  await expect(row).toContainText("8 GB RAM · 256 GB · Blue · New");
  await expect(row).toContainText("By IMEI (2)");
  await expect(row).toContainText("AED 999.00");

  await sku.getByLabel("SKU").fill("NOVA5-8-256-BLU");
  await sku.getByLabel("Price (AED, incl. VAT)").fill("999");
  await sku.getByRole("button", { name: "Save" }).click();
  await expect(sku.getByRole("alert")).toHaveText("That name or SKU is already used.");
  await expect(sku.getByLabel("SKU")).toHaveValue("NOVA5-8-256-BLU"); // a failed save keeps what was typed

  // Specs and company-wide edits are for all-branch roles; a branch manager sets their branch's price only.
  await expect(page.getByRole("form", { name: "Specs" })).toHaveCount(0);
  await expect(page.getByRole("form", { name: "Edit NOVA5-8-256-BLU" })).toHaveCount(0);
  await expect(page.getByRole("form", { name: "Price at Deira for NOVA5-8-256-BLU" })).toBeVisible();
  const modelUrl = page.url();
  await page.context().clearCookies();
  await login(page, "owner@demo.test");
  await page.goto(modelUrl);

  const specs = page.getByRole("form", { name: "Specs" });
  await specs.getByLabel("Battery (mAh)").fill("5000");
  await specs.getByLabel("5G").selectOption("yes");
  await specs.getByLabel("Source of these specs").fill("Manufacturer spec sheet");
  await specs.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("main")).toContainText("Source: Manufacturer spec sheet · verified");

  await specs.getByLabel("Battery (mAh)").fill("99");
  await specs.getByRole("button", { name: "Save" }).click();
  await expect(specs.getByRole("alert")).toContainText("Check: Battery (mAh)"); // out of range: refused, not dropped
  await expect(specs.getByLabel("Battery (mAh)")).toHaveValue("99");
});

test("a branch price override and archiving show up where staff sell", async ({ page }) => {
  await login(page, "manager.deira@demo.test");
  await page.goto("/b/DXB-01/catalog?q=Redmi");
  await page.getByRole("link", { name: "Xiaomi Redmi 14C" }).click();
  const edit = page.getByRole("form", { name: "Price at Deira for RM-14C-4-128-BLK" });
  await expect(edit.getByLabel("Deira price")).toHaveValue("299");
  await edit.getByLabel("Deira price").fill("279");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit.getByRole("status")).toHaveText("Saved.");

  await page.context().clearCookies();
  await login(page, "owner@demo.test"); // archiving applies to every branch
  await page.goto("/b/DXB-01/catalog?q=Redmi%20A3");
  await page.getByRole("link", { name: "Xiaomi Redmi A3" }).click();
  const a3 = page.getByRole("form", { name: "Edit RM-A3-3-64-BLK" });
  await expect(a3).toContainText("on hand across all branches");
  await a3.getByLabel("For sale at all branches").uncheck();
  await a3.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("row", { name: /RM-A3-3-64-BLK/ })).toContainText("Archived");

  await page.context().clearCookies();
  await login(page, "sales.deira@demo.test");
  const results = await assistant(page);
  await expect(results.getByRole("article", { name: /Redmi 14C/ })).toContainText("AED 279");
  await expect(results.getByRole("article", { name: /Redmi A3/ })).toHaveCount(0);
});

test("a salesperson can browse the catalog but not change it", async ({ page }) => {
  await login(page, "sales.deira@demo.test");
  await page.goto("/b/DXB-01/catalog");
  await expect(page.getByRole("list", { name: "Models" })).toContainText("Galaxy A05");
  await expect(page.getByRole("form", { name: "New model" })).toHaveCount(0);
  await page.getByRole("link", { name: "Samsung Galaxy A16" }).click();
  await expect(page.getByRole("main")).toContainText("Chipset");
  await expect(page.getByRole("form")).toHaveCount(0);
});
