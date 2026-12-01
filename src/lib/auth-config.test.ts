import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// With public sign-up on, "Confirm email" must stay on too: otherwise anyone can sign up with a pending
// invitee's email and get into that account (Phase 6b review C1).
describe("supabase/config.jsonc auth", () => {
  it("never allows sign-up without email confirmation", () => {
    const { config, error } = ts.parseConfigFileTextToJson("config.jsonc", readFileSync("supabase/config.jsonc", "utf8"));
    expect(error).toBeUndefined();
    if (config.auth.enable_signup) expect(config.auth.email.enable_confirmations).toBe(true);
  });
});
