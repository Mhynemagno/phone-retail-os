import { execSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { DEMO_PASSWORD, resetDatabase } from "./demo";

// Supabase's built-in emails (used until a custom SMTP sender allows our own templates) link to the auth server's
// /auth/v1/verify, which then sends people to our /auth/confirm with either ?code=... (sign-up, PKCE) or
// #access_token=... (invites). These tests follow exactly those links.
test.describe.configure({ mode: "serial" });
test.afterAll(() => resetDatabase());

const MAILPIT = "http://127.0.0.1:54324";
const status = () => JSON.parse(execSync("npx supabase status -o json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));

test.beforeAll(async () => {
  await fetch(`${MAILPIT}/api/v1/messages`, { method: "DELETE" });
});

test("a sign-up confirmed through Supabase's default email lands the owner in their new company", async ({ page, baseURL }) => {
  await page.goto("/signup");
  await page.getByLabel("Company name").fill("Default Link Phones");
  await page.getByLabel("Your name").fill("Dana Default");
  await page.getByLabel("First branch name").fill("Satwa");
  await page.getByLabel("Branch code").fill("STW-01");
  await page.getByLabel("Email").fill("dana@defaultlink.test");
  await page.getByLabel("Password").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Create company" }).click();
  await expect(page.getByRole("status")).toContainText("Check your email");

  // The default "Confirm signup" email links to {{ .ConfirmationURL }} = /auth/v1/verify?token={{ .TokenHash }}&type=signup&redirect_to=...
  await expect.poll(async () => (await (await fetch(`${MAILPIT}/api/v1/search?query=to:dana@defaultlink.test`)).json()).messages?.length ?? 0).toBe(1);
  const list = await (await fetch(`${MAILPIT}/api/v1/search?query=to:dana@defaultlink.test`)).json();
  const html = (await (await fetch(`${MAILPIT}/api/v1/message/${list.messages[0].ID}`)).json()).HTML as string;
  const tokenHash = new URL(/href="([^"]+)"/.exec(html)![1].replaceAll("&amp;", "&")).searchParams.get("token_hash")!;
  const verify = new URL(`${status().API_URL}/auth/v1/verify`);
  verify.searchParams.set("token", tokenHash);
  verify.searchParams.set("type", "signup");
  verify.searchParams.set("redirect_to", `${baseURL}/auth/confirm`);
  await page.goto(verify.toString());
  await expect(page).toHaveURL(/\/b\/STW-01$/);
  await expect(page.getByRole("banner")).toContainText("Default Link Phones");
});

test("an invite from Supabase's default email lets the new person set a password", async ({ page, baseURL }) => {
  const admin = createClient(status().API_URL, status().SECRET_KEY, { auth: { persistSession: false } });
  // The default "Invite user" email links to /auth/v1/verify?...&type=invite, which returns #access_token=... .
  const { data, error } = await admin.auth.admin.generateLink({
    type: "invite",
    email: "ivan@defaultlink.test",
    options: { redirectTo: `${baseURL}/auth/confirm` },
  });
  expect(error).toBeNull();
  await page.goto(data.properties!.action_link);
  await expect(page).toHaveURL(/\/account\/password/);
  await page.getByLabel("New password").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText("You haven't been assigned to a branch yet.")).toBeVisible();
});
