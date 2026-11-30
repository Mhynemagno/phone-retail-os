import { execSync } from "node:child_process";

// Fresh local database + seeds for every e2e run, so tests that change data stay independent.
export default function globalSetup() {
  execSync("npx supabase db reset", { stdio: "ignore" });
}
