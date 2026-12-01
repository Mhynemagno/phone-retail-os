import { execSync } from "node:child_process";
import type { Page } from "@playwright/test";

// Fictional local-only demo accounts from supabase/seeds/10_demo.sql (same password for all).
export const DEMO_PASSWORD = "demo-retail-2026";

export async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(DEMO_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

/** Fresh local database + seeds. Spec files that change data call this in afterAll so files stay independent. */
export function resetDatabase() {
  execSync("npx supabase db reset", { stdio: "ignore" });
}
