import { execSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { DEMO_PASSWORD, login, resetDatabase } from "./demo";

// This file changes seed data; restore it for the next spec file.
test.afterAll(() => resetDatabase());

// Serial: later tests change staff assignments that earlier tests read.
test.describe.configure({ mode: "serial" });

const NOT_FOUND = "We couldn't find that page";
const MAILPIT = "http://127.0.0.1:54324";

async function openStaff(page: Page, name: string) {
  await page.goto("/settings/staff");
  await page.getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

test("the Owner role is locked", async ({ page }) => {
  await login(page, "owner@demo.test");
  await page.goto("/settings/roles");
  await page.getByRole("link", { name: "Owner" }).click();
  await expect(page.getByLabel("Name")).toBeDisabled();
  await expect(page.getByRole("checkbox", { name: "Sell" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Delete role" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save role" })).toHaveCount(0);
});

test("an area manager only sees and assigns within their branches", async ({ page }) => {
  await login(page, "area.dubai@demo.test");
  await page.goto("/settings/staff");
  const table = page.getByRole("table");
  await expect(table).toContainText("Mariam Manager");
  await expect(table).toContainText("Karim Clerk");
  await expect(table).not.toContainText("Sara Sales"); // Sharjah
  await expect(table).not.toContainText("Omar Owner");

  await openStaff(page, "Sami Sales");
  await expect(page.getByRole("radio", { name: /^Owner/ })).toHaveCount(0);
  await expect(page.getByRole("radio", { name: /^Salesperson/ })).toBeVisible();
  await expect(page.getByText("Sharjah")).toHaveCount(0);

  await page.goto("/settings/roles");
  await expect(page.getByText(NOT_FOUND)).toBeVisible();
});

test("a branch manager invites a salesperson who can then sign in", async ({ page, browser }) => {
  await login(page, "manager.deira@demo.test");
  await page.goto("/settings/staff/invite");
  await page.getByLabel("Full name").fill("Leila Newsales");
  await page.getByLabel("Email").fill("new.sales@demo.test");
  await page.getByRole("radio", { name: /^Salesperson/ }).click();
  await page.getByRole("radio", { name: "Deira" }).click();
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page).toHaveURL(/\/settings\/staff$/);
  const row = page.getByRole("row", { name: /Leila Newsales/ });
  await expect(row).toContainText("Salesperson");
  await expect(row).toContainText("Deira");

  // Accept the invite from the local mail catcher, set a password, land on the branch.
  const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent("to:new.sales@demo.test")}`)).json();
  const message = await (await fetch(`${MAILPIT}/api/v1/message/${list.messages[0].ID}`)).json();
  const link = /href="([^"]+)"/.exec(message.HTML)![1].replaceAll("&amp;", "&");

  const invitee = await (await browser.newContext()).newPage();
  await invitee.goto(link);
  await expect(invitee).toHaveURL(/\/account\/password/);
  await invitee.getByLabel("New password").fill(DEMO_PASSWORD);
  await invitee.getByRole("button", { name: "Save password" }).click();
  await expect(invitee).toHaveURL(/\/b\/DXB-01$/);
});

test("the owner creates a custom Cashier role and assigns a new hire", async ({ page }) => {
  await login(page, "owner@demo.test");
  await page.goto("/settings/roles/new");
  await page.getByLabel("Name").fill("Cashier");
  await page.getByRole("radio", { name: "One branch" }).click();
  await page.getByLabel("Max discount (%)").fill("3");
  for (const p of ["View stock", "Sell", "Give discounts"]) await page.getByRole("checkbox", { name: p }).click();
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(page).toHaveURL(/\/settings\/roles$/);
  await expect(page.getByRole("link", { name: "Cashier" })).toBeVisible();

  await openStaff(page, "Nadia New");
  await page.getByRole("radio", { name: /^Cashier/ }).click();
  await page.getByRole("radio", { name: "Al Barsha" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/settings\/staff$/);

  await page.context().clearCookies();
  await login(page, "new.hire@demo.test");
  await expect(page).toHaveURL(/\/b\/DXB-02$/);
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "POS" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Adjust" })).toHaveCount(0);
  await page.goto("/b/DXB-01");
  await expect(page.getByText(NOT_FOUND)).toBeVisible();
});

test("the owner limits the area manager to the first branch", async ({ page }) => {
  await login(page, "owner@demo.test");
  await openStaff(page, "Aisha Area");
  await page.getByRole("checkbox", { name: "Al Barsha" }).click(); // untick
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/settings\/staff$/);

  await page.context().clearCookies();
  await login(page, "area.dubai@demo.test");
  await expect(page).toHaveURL(/\/b\/DXB-01$/);
  await page.goto("/b/DXB-02");
  await expect(page.getByText(NOT_FOUND)).toBeVisible();
});

async function mailsTo(email: string): Promise<Array<{ ID: string }>> {
  const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
  return (await res.json()).messages ?? [];
}

async function inviteLink(email: string, baseURL: string): Promise<string> {
  const [latest] = await mailsTo(email);
  const message = await (await fetch(`${MAILPIT}/api/v1/message/${latest.ID}`)).json();
  const href = /href="([^"]+)"/.exec(message.HTML)![1].replaceAll("&amp;", "&");
  const url = new URL(href);
  return new URL(url.pathname + url.search, baseURL).toString(); // local site_url port differs from the test server
}

test("inviting an email that is pending in another company is refused and harms nobody", async ({ page }) => {
  await fetch(`${MAILPIT}/api/v1/messages`, { method: "DELETE" }); // mail catcher survives DB resets
  await login(page, "owner@second.test");
  await page.goto("/settings/staff/invite");
  await page.getByLabel("Full name").fill("Pending Person");
  await page.getByLabel("Email").fill("pending@demo.test");
  await page.getByRole("radio", { name: /^Salesperson/ }).click();
  await page.getByRole("radio", { name: "Karama" }).click();
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page).toHaveURL(/\/settings\/staff$/);
  expect(await mailsTo("pending@demo.test")).toHaveLength(1);

  await page.context().clearCookies();
  await login(page, "manager.deira@demo.test");
  await page.goto("/settings/staff/invite");
  await page.getByLabel("Full name").fill("Pending Person");
  await page.getByLabel("Email").fill("pending@demo.test");
  await page.getByRole("radio", { name: /^Salesperson/ }).click();
  await page.getByRole("radio", { name: "Deira" }).click();
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(await mailsTo("pending@demo.test")).toHaveLength(1); // no second email

  await page.context().clearCookies();
  await login(page, "owner@second.test");
  await page.goto("/settings/staff");
  const row = page.getByRole("row", { name: /Pending Person/ });
  await expect(row).toContainText("Salesperson");
  await expect(row).toContainText("Karama");
});

test("an owner invited from the Supabase dashboard can accept the invite", async ({ page, baseURL }) => {
  const status = JSON.parse(execSync("npx supabase status -o json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  const admin = createClient(status.API_URL, status.SECRET_KEY, { auth: { persistSession: false } });
  // Dashboard invites carry no redirect URL.
  const { error } = await admin.auth.admin.inviteUserByEmail("dashboard.owner@demo.test");
  expect(error).toBeNull();

  await page.goto(await inviteLink("dashboard.owner@demo.test", baseURL!));
  await expect(page).toHaveURL(/\/account\/password/);
  await page.getByLabel("New password").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("You haven't been assigned to a branch yet.")).toBeVisible();
});
