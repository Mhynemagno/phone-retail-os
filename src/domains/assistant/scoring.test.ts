import { describe, expect, it } from "vitest";
import { PROFILES, profilesSchema } from "./profiles";
import { rankCandidates } from "./scoring";
import { phone } from "./test-fixtures";

describe("usage profiles", () => {
  it("are valid: non-negative weights, every profile has some weight", () => {
    expect(profilesSchema.safeParse(PROFILES).success).toBe(true);
  });
});

describe("rankCandidates", () => {
  it("ranks a fast 120 Hz phone above a basic 60 Hz phone for gaming", () => {
    const fast = phone({ sku: "FAST", ramGb: 8, specs: { performance_tier: "upper_mid", refresh_hz: 120 } });
    const basic = phone({ sku: "BASIC", ramGb: 4, specs: { performance_tier: "entry", refresh_hz: 60 } });
    expect(rankCandidates([basic, fast], "gaming", 1000).map((r) => r.sku)).toEqual(["FAST", "BASIC"]);
  });

  it("never treats a missing spec as a weakness", () => {
    const known60 = phone({ sku: "K", specs: { performance_tier: "mid", refresh_hz: 60, battery_mah: 5000 } });
    const unknownHz = phone({ sku: "U", specs: { performance_tier: "mid", battery_mah: 5000 } });
    const [u] = rankCandidates([unknownHz], "gaming", 1000);
    const [k] = rankCandidates([known60], "gaming", 1000);
    expect(u.score).toBeGreaterThanOrEqual(k.score);
    expect(u.unknown).toContain("Screen refresh rate");
    expect(u.tradeOffs.join(" ")).not.toMatch(/Hz/);
  });

  it("explains recommendations with the phone's actual values", () => {
    const [r] = rankCandidates([phone({ sku: "B", specs: { battery_mah: 5000, performance_tier: "mid", network_5g: true, nfc: true } })], "browsing", 400);
    expect(r.reasons.join(" ")).toContain("5,000 mAh");
  });

  it("flags phones with too little verified data and invents no weaknesses", () => {
    const [r] = rankCandidates([phone({ sku: "EMPTY", ramGb: null, storageGb: null, specs: {} })], "photography", 400);
    expect(r.limitedData).toBe(true);
    expect(r.tradeOffs).toEqual([]);
  });

  it("breaks score ties by lower price", () => {
    const a = phone({ sku: "A", price: 299, specs: { performance_tier: "entry" } });
    const b = phone({ sku: "B", price: 289, specs: { performance_tier: "entry" } });
    expect(rankCandidates([a, b], "gaming", 300).map((r) => r.sku)).toEqual(["B", "A"]);
  });
});
