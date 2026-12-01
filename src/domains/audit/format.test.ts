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
  it("names known ids, drops unknown ids, and summarises lists instead of dumping them", () => {
    const A = "471b5223-b0ec-4642-93ba-225f1c9460a2";
    const B = "7cfd7fde-2975-4516-998e-9f215133e6ba";
    const names = new Map([[A, "Second Branch"], [B, "Main Branch"]]);
    expect(describeChange(null, { from: B, to: A, items: [{ variant_id: "x", quantity: 3 }] }, names)).toBe(
      "from: Main Branch; to: Second Branch; items: 1 line",
    );
    expect(describeChange(null, { devices: [], items: [{ a: 1 }, { a: 2 }], other: "0b6f1c1e-3c2d-4e5f-8a9b-0c1d2e3f4a5b" })).toBe("items: 2 lines");
    expect(describeChange(null, { devices: ["d1", "d2"] })).toBe("devices: 2");
  });
  it("shows branch lists by name", () => {
    const A = "471b5223-b0ec-4642-93ba-225f1c9460a2";
    expect(describeChange({ branch_ids: [] }, { branch_ids: [A] }, new Map([[A, "Second Branch"]]))).toBe("branches: — → Second Branch");
  });
});
