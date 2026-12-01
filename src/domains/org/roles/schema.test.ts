import { describe, expect, it } from "vitest";
import { roleInput } from "./schema";

const valid = { name: "Cashier", description: "", branchScope: "SINGLE", maxDiscountPct: 3, permissions: ["sales.create"] };

describe("roleInput", () => {
  it("accepts a valid role", () => {
    expect(roleInput.safeParse(valid).success).toBe(true);
  });

  it("rejects a blank name", () => {
    expect(roleInput.safeParse({ ...valid, name: "   " }).success).toBe(false);
  });

  it("rejects a discount above 100%", () => {
    expect(roleInput.safeParse({ ...valid, maxDiscountPct: 101 }).success).toBe(false);
  });

  it("rejects an unknown permission", () => {
    expect(roleInput.safeParse({ ...valid, permissions: ["sales.fly"] }).success).toBe(false);
  });
});
