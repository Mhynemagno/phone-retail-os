import { expect, test } from "@playwright/test";
import { adminQuery, pool, withUser } from "../db/client";
import { login, resetDatabase } from "./demo";

// This file changes seed data; restore it for the next spec file.
test.afterAll(async () => {
  await pool.end(); // close DB connections before the reset restarts Postgres
  resetDatabase();
});

const NOT_FOUND = "We couldn't find that page";

async function userId(email: string): Promise<string> {
  const { rows } = await adminQuery<{ id: string }>("select tests.user_id($1) as id", [email]);
  return rows[0].id;
}

test("logged-out visitors are sent to the login page", async ({ page }) => {
  await page.goto("/b/DXB-01");
  await expect(page).toHaveURL(/\/login/);
});

test("a salesperson lands on their only branch and cannot open another", async ({ page }) => {
  await login(page, "sales.deira@demo.test");
  await expect(page).toHaveURL(/\/b\/DXB-01$/);
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "POS" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Staff" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Roles" })).toHaveCount(0);
  await page.goto("/b/DXB-02");
  await expect(page.getByText(NOT_FOUND)).toBeVisible();
});

test("an area manager sees only their two branches", async ({ page }) => {
  await login(page, "area.dubai@demo.test");
  await expect(page).toHaveURL(/\/select-branch$/);
  const list = page.getByRole("list", { name: "Branches" });
  await expect(list.getByRole("link")).toHaveCount(2);
  await expect(list.getByRole("link", { name: /Deira/ })).toBeVisible();
  await expect(list.getByRole("link", { name: /Al Barsha/ })).toBeVisible();
  await page.goto("/b/SHJ-01");
  await expect(page.getByText(NOT_FOUND)).toBeVisible();
  await page.goto("/b/DXB-01");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Staff" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Roles" })).toHaveCount(0);
});

test("owners see all of their own company's branches and nothing else", async ({ page }) => {
  await login(page, "owner@demo.test");
  await expect(page.getByRole("list", { name: "Branches" }).getByRole("link")).toHaveCount(3);
  await page.goto("/b/DXB-01");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Staff" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Roles" })).toBeVisible();

  await page.context().clearCookies();
  await login(page, "owner@second.test");
  await expect(page).toHaveURL(/\/b\/DXB-01$/);
  await expect(page.getByRole("banner")).toContainText("Karama");
});

test("same branch code in another company resolves to that company's branch", async ({ page }) => {
  await login(page, "sales@second.test");
  await expect(page).toHaveURL(/\/b\/DXB-01$/);
  await expect(page.getByRole("banner")).toContainText("Karama");
  await expect(page.getByRole("banner")).not.toContainText("Deira");
});

test("an unassigned employee gets a clear message", async ({ page }) => {
  await login(page, "new.hire@demo.test");
  await expect(page.getByText("You haven't been assigned to a branch yet.")).toBeVisible();
});

test("moving an employee takes effect on their next request", async ({ page }) => {
  await login(page, "manager.deira@demo.test");
  await expect(page).toHaveURL(/\/b\/DXB-01$/);

  const owner = await userId("owner@demo.test");
  const manager = await userId("manager.deira@demo.test");
  const { rows } = await adminQuery<{ role_id: string; barsha: string }>(
    `select p.role_id, (select id from public.branches where code = 'DXB-02' and organization_id = p.organization_id) as barsha
       from public.profiles p where p.id = $1`,
    [manager],
  );
  await withUser(owner, (c) =>
    c.query("select public.assign_staff($1, $2, array[$3]::uuid[], true)", [manager, rows[0].role_id, rows[0].barsha]),
  );

  await page.reload();
  await expect(page.getByText(NOT_FOUND)).toBeVisible();
  await page.goto("/select-branch");
  await expect(page).toHaveURL(/\/b\/DXB-02$/);
});
