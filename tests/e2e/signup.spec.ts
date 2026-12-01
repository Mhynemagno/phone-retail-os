import { expect, test } from "@playwright/test";
import { DEMO_PASSWORD, login, resetDatabase } from "./demo";

test.describe.configure({ mode: "serial" });
test.afterAll(() => resetDatabase());

const MAILPIT = "http://127.0.0.1:54324";

async function fillSignup(page: import("@playwright/test").Page, email: string, password = DEMO_PASSWORD) {
  await page.goto("/login");
  await page.getByRole("link", { name: "Create a company account" }).click();
  await page.getByLabel("Company name").fill("Gulf Gadgets LLC");
  await page.getByLabel("Your name").fill("Ghada Gadget");
  await page.getByLabel("First branch name").fill("Karama");
  await page.getByLabel("Branch code").fill("krm-01");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create company" }).click();
}

/** The link in the newest email to `email`, pointed at the test server (local site_url uses another port). */
async function emailLink(email: string, baseURL: string): Promise<string | null> {
  const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json();
  if (!list.messages?.length) return null;
  const message = await (await fetch(`${MAILPIT}/api/v1/message/${list.messages[0].ID}`)).json();
  const url = new URL(/href="([^"]+)"/.exec(message.HTML)![1].replaceAll("&amp;", "&"));
  return new URL(url.pathname + url.search, baseURL).toString();
}

test.beforeAll(async () => {
  await fetch(`${MAILPIT}/api/v1/messages`, { method: "DELETE" }); // mail catcher survives DB resets
});

test("a retailer signs up, confirms their email, and becomes the Owner of their new company", async ({ page, baseURL }) => {
  await fillSignup(page, "ghada@gulfgadgets.test");
  await expect(page.getByRole("status")).toContainText("Check your email");

  await expect.poll(() => emailLink("ghada@gulfgadgets.test", baseURL!)).not.toBeNull();
  await page.goto((await emailLink("ghada@gulfgadgets.test", baseURL!))!);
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

test("signing up with a pending invitee's email doesn't get a stranger into that account", async ({ page, browser }) => {
  await login(page, "owner@demo.test");
  await page.goto("/settings/staff/invite");
  await page.getByLabel("Full name").fill("Ivy Invitee");
  await page.getByLabel("Email").fill("ivy@demo.test");
  await page.getByRole("radio", { name: /^Salesperson/ }).click();
  await page.getByRole("radio", { name: "Deira" }).click();
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page).toHaveURL(/\/settings\/staff$/);

  const stranger = await (await browser.newContext()).newPage();
  await fillSignup(stranger, "ivy@demo.test", "stranger-password-1");
  // The same answer as for anyone ("Check your email", or the generic refusal under the email rate limit): never a session.
  await expect(stranger.getByRole("status").or(stranger.getByRole("alert").filter({ hasText: "couldn't create" }))).toBeVisible();
  await stranger.goto("/b/DXB-01");
  await expect(stranger).toHaveURL(/\/login/); // no session
  await stranger.getByLabel("Email").fill("ivy@demo.test");
  await stranger.getByLabel("Password").fill("stranger-password-1");
  await stranger.getByRole("button", { name: "Sign in" }).click();
  await expect(stranger.getByRole("alert").filter({ hasText: "incorrect" })).toBeVisible();
});

test("signing up with an email that already has an account changes nothing", async ({ page }) => {
  await fillSignup(page, "owner@demo.test", "another-password-1");
  // "Check your email", or the generic refusal once the auth server's email rate limit kicks in: never a session.
  await expect(page.getByRole("status").or(page.getByRole("alert").filter({ hasText: "couldn't create" }))).toBeVisible();
  await expect(page).toHaveURL(/\/signup$/);
  await login(page, "owner@demo.test"); // the real password still works
  await expect(page.getByRole("list", { name: "Branches" })).toContainText("Deira");
});
