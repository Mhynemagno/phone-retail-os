import { describe, expect, it } from "vitest";
import { compareVariants } from "./compare";
import { phone } from "./test-fixtures";

const a = phone({ sku: "A", price: 289, ramGb: 4, specs: { battery_mah: 5000, refresh_hz: 60, network_5g: false } });
const b = phone({ sku: "B", price: 299, ramGb: 3, specs: { battery_mah: 5000, refresh_hz: 90 } });

describe("compareVariants", () => {
  it("marks the better value per row, and nothing on ties or unknowns", () => {
    const { rows } = compareVariants([a, b], "browsing", 300);
    const row = (label: string) => rows.find((r) => r.label === label)!;
    expect(row("Price").best).toBe(0);
    expect(row("RAM").best).toBe(0);
    expect(row("Screen refresh rate").best).toBe(1);
    expect(row("Battery capacity").best).toBeNull(); // tie
    expect(row("5G").best).toBeNull(); // unknown for B
    expect(row("5G").values[1]).toBe("Not verified");
  });

  it("lists strengths and weaknesses only from known, comparable values", () => {
    const { phones } = compareVariants([a, b], "browsing", 300);
    expect(phones[1].weaknesses.join(" ")).not.toMatch(/5G/);
    expect(phones[0].strengths.join(" ")).toMatch(/Price/);
  });

  it("calls it too close when two phones score about the same", () => {
    const twin = phone({ sku: "T", price: 289, ramGb: 4, specs: { battery_mah: 5000, refresh_hz: 60, network_5g: false } });
    expect(compareVariants([a, twin], "browsing", 300).verdict).toMatch(/Too close to call/);
  });

  it("won't name a winner when the top phone has too little verified data", () => {
    const thin = phone({ sku: "THIN", model: "Thin", ramGb: null, specs: { refresh_hz: 120 } });
    const full = phone({ sku: "FULL", model: "Full", ramGb: 4, specs: { performance_tier: "entry", refresh_hz: 60 } });
    expect(compareVariants([thin, full], "gaming").verdict).not.toMatch(/Thin is the better fit/);
  });

  it("names the better phone for the usage when there is a clear winner", () => {
    const strong = phone({ sku: "S", model: "Strong", specs: { performance_tier: "upper_mid", refresh_hz: 120 }, ramGb: 8 });
    const weak = phone({ sku: "W", model: "Weak", specs: { performance_tier: "entry", refresh_hz: 60 }, ramGb: 3 });
    expect(compareVariants([weak, strong], "gaming").verdict).toMatch(/For gaming, the Demo Strong is the better fit/);
  });
});
