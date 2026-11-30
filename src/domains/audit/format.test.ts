import { describe, expect, it } from "vitest";
import { describeChange } from "./format";

describe("describeChange", () => {
  it("lists only what changed, before → after", () => {
    expect(describeChange({ sku: "A", default_price: "299.00" }, { sku: "A", default_price: "350.00" })).toBe("default_price: 299.00 → 350.00");
  });
  it("shows a cleared value", () => {
    expect(describeChange({ price: "279.00", branch_id: "x" }, null)).toBe("price: 279.00 → —");
  });
  it("lists new values when there is no before, without ids", () => {
    expect(describeChange(null, { code: "DXB-03", name: "Mirdif", branch_id: "x" })).toBe("code: DXB-03; name: Mirdif");
  });
});
