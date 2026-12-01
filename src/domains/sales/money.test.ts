import { describe, expect, it } from "vitest";
import { cartTotals, formatAed, lineTotals, maxDiscount, splitVat } from "./money";

describe("splitVat (VAT-inclusive)", () => {
  it("splits AED 39 at 5% into 37.14 net + 1.86 VAT (not 5% of 39)", () => {
    expect(splitVat(39, 0.05)).toEqual({ net: 37.14, vat: 1.86 });
  });

  it("handles zero", () => {
    expect(splitVat(0, 0.05)).toEqual({ net: 0, vat: 0 });
  });

  it("splits AED 279 into 265.71 + 13.29", () => {
    expect(splitVat(279, 0.05)).toEqual({ net: 265.71, vat: 13.29 });
  });
});

describe("lineTotals and cartTotals", () => {
  const lines = [
    { unitPrice: 289, quantity: 1, discount: 10 },
    { unitPrice: 299, quantity: 2, discount: 0 },
    { unitPrice: 0.99, quantity: 3, discount: 0.01 },
  ];

  it("keeps net + VAT = gross on every line", () => {
    for (const l of lines) {
      const t = lineTotals(l, 0.05);
      expect(Math.round((t.net + t.vat) * 100)).toBe(Math.round(t.gross * 100));
    }
  });

  it("sums invoice totals from the lines", () => {
    const totals = cartTotals(lines, 0.05);
    const each = lines.map((l) => lineTotals(l, 0.05));
    expect(totals.gross).toBeCloseTo(each.reduce((n, l) => n + l.gross, 0), 10);
    expect(totals.vat).toBeCloseTo(each.reduce((n, l) => n + l.vat, 0), 10);
    expect(totals.subtotal).toBeCloseTo(289 + 598 + 2.97, 10);
    expect(totals.discount).toBeCloseTo(10.01, 10);
  });
});

describe("maxDiscount", () => {
  it("is the role's percentage of the line, rounded to fils", () => {
    expect(maxDiscount(289, 1, 5)).toBe(14.45);
    expect(maxDiscount(299, 2, 15)).toBe(89.7);
  });
});

describe("formatAed", () => {
  it("always shows two decimals", () => {
    expect(formatAed(299.5)).toBe("AED 299.50");
    expect(formatAed(1234)).toBe("AED 1,234.00");
  });
});
