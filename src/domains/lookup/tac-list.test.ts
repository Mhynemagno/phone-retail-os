import { describe, expect, it } from "vitest";
import { parseTacList } from "./tac-list";

const csv = (...lines: string[]) => ["Brand,TAC,SPECS", ...lines].join("\n");

describe("parseTacList", () => {
  it("takes the marketing name, drops the brand prefix and tidies the casing", () => {
    expect(parseTacList(csv('SAMSUNG,35005111,"SAMSUNG GALAXY A16 5G, Samsung SM-A166U, US Model, 2024"'))).toEqual([
      { tac: "35005111", brand: "Samsung", model: "Galaxy A16 5G" },
    ]);
    expect(parseTacList(csv('APPLE,35013246,"APPLE IPHONE 17 PRO MAX, N/A, A3525, 2025"'))[0].model).toBe("iPhone 17 Pro Max");
  });

  it("handles rows whose first part is only the brand", () => {
    expect(parseTacList(csv('INFINIX,35015716,"INFINIX, INFINIX HOT 40"'))[0]).toEqual({ tac: "35015716", brand: "Infinix", model: "Hot 40" });
  });

  it("reads quoted commas and doubled quotes", () => {
    expect(parseTacList(csv('NOTHING,35000003,"NOTHING PHONE ""3A"", A001T, 2025"'))[0].model).toBe('Phone "3A"');
  });

  it("zero-pads short legacy TACs and skips invalid ones", () => {
    const rows = parseTacList(csv("NOKIA,1234567,NOKIA 3310", "NOKIA,abc,NOKIA 3310", "NOKIA,123456789,NOKIA 3310", "NOKIA,35000004,"));
    expect(rows).toEqual([{ tac: "01234567", brand: "Nokia", model: "3310" }]);
  });

  it("keeps the first row for a repeated TAC", () => {
    expect(parseTacList(csv("APPLE,35000005,APPLE IPHONE 16", "APPLE,35000005,APPLE IPHONE 16 PLUS"))).toHaveLength(1);
  });

  it("skips placeholder names and spells known brands properly", () => {
    const rows = parseTacList(csv("APPLE,35000006,UNKNOWN", 'APPLE,35000007,"N/A, A3525"', "SAMSUNG,35000008,TEST IMEI", "ONEPLUS,35000009,ONEPLUS 13"));
    expect(rows).toEqual([{ tac: "35000009", brand: "OnePlus", model: "13" }]);
  });

  it("keeps the model when it does not start with the brand", () => {
    expect(parseTacList(csv('XIAOMI,86302407,"REDMI NOTE 14S, 2502FRA65G"'))[0]).toEqual({ tac: "86302407", brand: "Xiaomi", model: "Redmi Note 14S" });
  });
});
