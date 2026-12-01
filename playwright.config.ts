import { execSync } from "node:child_process";
import { defineConfig, devices } from "@playwright/test";
import { MOCK_IMEI_KEY, MOCK_IMEI_PORT } from "./tests/support/mock-imei-provider";

// E2E runs against the LOCAL Supabase stack (never the cloud dev/prod projects).
function localSupabaseEnv(): Record<string, string> {
  const status = JSON.parse(execSync("npx supabase status -o json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  return {
    NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
    SUPABASE_SECRET_KEY: status.SECRET_KEY,
    // Outside IMEI lookups go to the local mock started in global-setup.ts (never a real provider in tests).
    IMEI_LOOKUP_PROVIDER: "hicelltek",
    IMEI_LOOKUP_API_KEY: MOCK_IMEI_KEY,
    IMEI_LOOKUP_BASE_URL: `http://127.0.0.1:${MOCK_IMEI_PORT}`,
  };
}

const PORT = 3100;

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next dev --port ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: localSupabaseEnv(),
  },
});
