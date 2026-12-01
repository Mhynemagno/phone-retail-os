import { execSync } from "node:child_process";
import { startMockImeiProvider } from "../support/mock-imei-provider";

// Fresh local database + seeds for every e2e run, so tests that change data stay independent.
// Also a local stand-in for the outside IMEI database (the app is pointed at it in playwright.config.ts).
export default async function globalSetup() {
  execSync("npx supabase db reset", { stdio: "ignore" });
  const mock = await startMockImeiProvider();
  return () => new Promise<void>((resolve) => mock.close(() => resolve()));
}
