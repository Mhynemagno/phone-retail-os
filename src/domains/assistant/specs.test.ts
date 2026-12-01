import { describe, expect, it } from "vitest";
import { parseSpecs } from "./specs";

describe("parseSpecs", () => {
  it("keeps valid known keys", () => {
    expect(parseSpecs({ battery_mah: 5000, refresh_hz: 90, panel: "LCD", network_5g: false })).toEqual({
      battery_mah: 5000,
      refresh_hz: 90,
      panel: "LCD",
      network_5g: false,
    });
  });

  it("drops unknown keys and values of the wrong type", () => {
    expect(parseSpecs({ battery_mah: "lots", megapixels: 200, refresh_hz: 120 })).toEqual({ refresh_hz: 120 });
  });

  it("drops out-of-range values", () => {
    expect(parseSpecs({ performance_tier: "godlike", battery_mah: -5 })).toEqual({});
  });

  it("accepts empty or missing specs", () => {
    expect(parseSpecs({})).toEqual({});
    expect(parseSpecs(null)).toEqual({});
  });
});
