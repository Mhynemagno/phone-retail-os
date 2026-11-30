import { describe, expect, it } from "vitest";
import { classifyStock, dubaiToday, parseFilters, summarize, type DailyRow, type StockRow } from "./report";

const day = (over: Partial<DailyRow>): DailyRow => ({
  business_date: "2026-11-10", branch_id: "b1", sales_count: 0, units: 0, sales_gross: 0, discounts: 0, net_sales: 0, vat: 0,
  returns_count: 0, returned_units: 0, returns_gross: 0, returns_net: 0, returns_vat: 0,
  cogs: 0, returns_cogs: 0, payment_fees: 0, lines_without_cost: 0, ...over,
});
const B = "aaaaaaaa-0000-4000-8000-000000000001";

describe("dubaiToday", () => {
  it("uses the Dubai calendar date", () => {
    expect(dubaiToday(new Date("2026-11-10T21:30:00Z"))).toBe("2026-11-11");
    expect(dubaiToday(new Date("2026-11-10T19:59:00Z"))).toBe("2026-11-10");
  });
});

describe("parseFilters", () => {
  it("defaults to the first of the month through today", () => {
    expect(parseFilters({}, "2026-11-30")).toEqual({ ok: true, filters: { from: "2026-11-01", to: "2026-11-30", branchIds: [] } });
  });
  it("reads dates and branches", () => {
    const r = parseFilters({ from: "2026-11-02", to: "2026-11-05", branch: [B, B] }, "2026-11-30");
    expect(r).toEqual({ ok: true, filters: { from: "2026-11-02", to: "2026-11-05", branchIds: [B] } });
  });
  it.each([
    [{ from: "2026-11-10", to: "2026-11-01" }, "The start date must be on or before the end date."],
    [{ from: "2025-01-01", to: "2026-11-30" }, "Choose a range of at most 366 days."],
    [{ from: "2026-02-30", to: "2026-03-01" }, "Enter dates as YYYY-MM-DD."],
    [{ from: "yesterday" }, "Enter dates as YYYY-MM-DD."],
    [{ from: "2026-13-01" }, "Enter dates as YYYY-MM-DD."],
    [{ to: "2026-00-10" }, "Enter dates as YYYY-MM-DD."],
    [{ branch: "not-a-uuid" }, "Unknown branch."],
  ])("rejects %j", (sp, error) => {
    const r = parseFilters(sp, "2026-11-30");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toBe(error);
      expect(r.filters).toEqual({ from: "2026-11-01", to: "2026-11-30", branchIds: [] });
    }
  });
});

describe("summarize", () => {
  it("nets returns off sales and computes profit, margin and contribution", () => {
    const s = summarize([
      day({ sales_count: 1, units: 2, sales_gross: 598, net_sales: 569.52, vat: 28.48, cogs: 420 }),
      day({ business_date: "2026-11-11", sales_count: 1, units: 1, sales_gross: 600, discounts: 49, net_sales: 571.43, vat: 28.57, cogs: 520, payment_fees: 30 }),
      day({ business_date: "2026-11-12", returns_count: 1, returned_units: 1, returns_gross: 299, returns_net: 284.76, returns_vat: 14.24, returns_cogs: 210 }),
    ]);
    expect(s).toMatchObject({ salesCount: 2, units: 2, salesGross: 1198, discounts: 49, returnsGross: 299, returnsCount: 1 });
    expect(s.netSales).toBe(856.19); // 569.52 + 571.43 − 284.76
    expect(s.vat).toBe(42.81);
    expect(s.cogs).toBe(730);
    expect(s.grossProfit).toBe(126.19);
    expect(s.margin).toBeCloseTo(126.19 / 856.19, 6);
    expect(s.fees).toBe(30);
    expect(s.contribution).toBe(96.19);
  });
  it("hides profit when any branch-day has no cost access", () => {
    const s = summarize([day({ net_sales: 100 }), day({ branch_id: "b2", net_sales: 50, cogs: null, returns_cogs: null, payment_fees: null })]);
    expect(s.netSales).toBe(150);
    expect([s.cogs, s.grossProfit, s.margin, s.fees, s.contribution]).toEqual([null, null, null, null, null]);
  });
  it("an empty period is zero, not hidden", () => {
    expect(summarize([])).toMatchObject({ netSales: 0, cogs: 0, grossProfit: 0, fees: 0, contribution: 0, margin: null });
  });
});

describe("classifyStock", () => {
  const row = (over: Partial<StockRow>): StockRow => ({
    branch_id: "b1", variant_id: "v", sku: "S", brand: "B", model: "M", tracking_method: "QUANTITY",
    on_hand: 5, reserved: 0, quarantined: 0, in_transit_out: 0, available: 5, stock_value: 100,
    last_sold_at: "2026-11-20T10:00:00Z", aging_since: "2026-11-20T10:00:00Z", ...over,
  });
  it("finds low stock, slow movers and ages units", () => {
    const c = classifyStock(
      [
        row({ sku: "LOW", available: 2, on_hand: 2 }),
        row({ sku: "OUT", available: 0, on_hand: 0, stock_value: 0, aging_since: null }),
        row({ sku: "SLOW", last_sold_at: "2026-09-01T10:00:00Z", aging_since: "2026-08-01T10:00:00Z" }),
        row({ sku: "NEVER", last_sold_at: null, on_hand: 3, available: 3, aging_since: "2026-08-15T10:00:00Z" }),
        row({ sku: "NEW", last_sold_at: null, aging_since: "2026-11-25T10:00:00Z" }), // just arrived: not slow yet
        row({ sku: "EDGE", on_hand: 1, available: 3, last_sold_at: "2026-11-01T10:00:00Z", aging_since: "2026-10-30T21:00:00Z" }), // Oct 31 in Dubai (30 days), Oct 30 in UTC (31)
      ],
      "2026-11-30",
    );
    expect(c.low.map((r) => r.sku)).toEqual(["LOW", "OUT"]);
    expect(c.slow.map((r) => r.sku)).toEqual(["SLOW", "NEVER"]);
    expect(c.aging).toEqual({ "0–30": 8, "31–60": 0, "61–90": 0, "90+": 8, unknown: 0 });
    expect(c.value).toBe(500);
  });
  it("hides stock value when a row is hidden", () => {
    expect(classifyStock([row({ stock_value: null })], "2026-11-30").value).toBeNull();
  });
});
