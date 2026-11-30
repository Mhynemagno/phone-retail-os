// Business Central: filters, totals and stock classification (definitions in the Phase 6 plan).
import { z } from "zod";

export type DailyRow = {
  business_date: string; branch_id: string;
  sales_count: number; units: number; sales_gross: number; discounts: number; net_sales: number; vat: number;
  returns_count: number; returned_units: number; returns_gross: number; returns_net: number; returns_vat: number;
  cogs: number | null; returns_cogs: number | null; payment_fees: number | null; lines_without_cost: number;
};
export type StockRow = {
  branch_id: string; variant_id: string; sku: string; brand: string; model: string; tracking_method: string;
  on_hand: number; reserved: number; quarantined: number; in_transit_out: number; available: number;
  stock_value: number | null; last_sold_at: string | null; aging_since: string | null;
};
export type Filters = { from: string; to: string; branchIds: string[] };

export const LOW_STOCK_AT = 2; // shortcut: one threshold for every SKU; replace with per-SKU reorder levels when they exist
export const SLOW_AFTER_DAYS = 60;

const dubaiDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai", year: "numeric", month: "2-digit", day: "2-digit" });
export const dubaiToday = (now = new Date()) => dubaiDate.format(now);

const DAY_MS = 86_400_000;
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
const isDate = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
};
const uuid = z.uuid();

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

/** URL search params → report filters. Invalid input returns the defaults plus a message for the page. */
export function parseFilters(sp: Params, today: string): { ok: true; filters: Filters } | { ok: false; error: string; filters: Filters } {
  const defaults: Filters = { from: `${today.slice(0, 8)}01`, to: today, branchIds: [] };
  const fail = (error: string) => ({ ok: false as const, error, filters: defaults });
  const from = one(sp.from) ?? defaults.from;
  const to = one(sp.to) ?? defaults.to;
  if (!isDate(from) || !isDate(to)) return fail("Enter dates as YYYY-MM-DD.");
  if (from > to) return fail("The start date must be on or before the end date.");
  if (days(from, to) > 365) return fail("Choose a range of at most 366 days.");
  const raw = [sp.branch ?? []].flat();
  if (raw.length > 200 || raw.some((b) => !uuid.safeParse(b).success)) return fail("Unknown branch.");
  return { ok: true, filters: { from, to, branchIds: [...new Set(raw)] } };
}

// Sums in fils so money totals don't drift.
const fils = (n: number) => Math.round(n * 100);
const aed = (f: number) => f / 100;
function total(rows: DailyRow[], pick: (r: DailyRow) => number | null): number | null {
  let t = 0;
  for (const r of rows) {
    const v = pick(r);
    if (v === null) return null; // a hidden column anywhere hides the total
    t += fils(v);
  }
  return aed(t);
}

export type Summary = ReturnType<typeof summarize>;

/** KPIs for a set of daily rows: sales net of returns, profit and contribution when visible. */
export function summarize(rows: DailyRow[]) {
  const sum = (pick: (r: DailyRow) => number) => total(rows, pick) as number;
  const netSales = aed(fils(sum((r) => r.net_sales)) - fils(sum((r) => r.returns_net)));
  const cogsGross = total(rows, (r) => r.cogs);
  const cogsReturned = total(rows, (r) => r.returns_cogs);
  const cogs = cogsGross === null || cogsReturned === null ? null : aed(fils(cogsGross) - fils(cogsReturned));
  const grossProfit = cogs === null ? null : aed(fils(netSales) - fils(cogs));
  const fees = total(rows, (r) => r.payment_fees);
  return {
    salesCount: rows.reduce((n, r) => n + r.sales_count, 0),
    units: rows.reduce((n, r) => n + r.units - r.returned_units, 0),
    salesGross: sum((r) => r.sales_gross),
    discounts: sum((r) => r.discounts),
    returnsCount: rows.reduce((n, r) => n + r.returns_count, 0),
    returnsGross: sum((r) => r.returns_gross),
    netSales,
    vat: aed(fils(sum((r) => r.vat)) - fils(sum((r) => r.returns_vat))),
    cogs,
    grossProfit,
    margin: grossProfit === null || netSales === 0 ? null : grossProfit / netSales,
    fees,
    contribution: grossProfit === null || fees === null ? null : aed(fils(grossProfit) - fils(fees)),
    linesWithoutCost: rows.reduce((n, r) => n + r.lines_without_cost, 0),
  };
}

/** Group rows by a key and summarize each group, keeping first-seen order. */
export function summarizeBy(rows: DailyRow[], key: (r: DailyRow) => string): Array<[string, Summary]> {
  const groups = new Map<string, DailyRow[]>();
  for (const r of rows) groups.set(key(r), [...(groups.get(key(r)) ?? []), r]);
  return [...groups].map(([k, g]) => [k, summarize(g)]);
}

export const AGE_BUCKETS = ["0–30", "31–60", "61–90", "90+"] as const;

/** Low stock, slow movers, units by age, and total value at cost (null when any row is hidden). */
export function classifyStock(rows: StockRow[], today: string) {
  const age = (iso: string) => days(dubaiToday(new Date(iso)), today);
  const aging: Record<(typeof AGE_BUCKETS)[number] | "unknown", number> = { "0–30": 0, "31–60": 0, "61–90": 0, "90+": 0, unknown: 0 };
  let value: number | null = 0;
  for (const r of rows) {
    if (r.on_hand > 0) {
      const d = r.aging_since ? age(r.aging_since) : null;
      const bucket = d === null ? "unknown" : d <= 30 ? "0–30" : d <= 60 ? "31–60" : d <= 90 ? "61–90" : "90+";
      aging[bucket] += r.on_hand;
    }
    value = value === null || r.stock_value === null ? null : value + fils(r.stock_value);
  }
  return {
    low: rows.filter((r) => r.available <= LOW_STOCK_AT),
    // Slow: nothing sold, and nothing arrived, in the window (fresh stock isn't slow yet).
    slow: rows.filter((r) => {
      const latest = [r.last_sold_at, r.aging_since].filter((x): x is string => !!x).sort().at(-1);
      return r.on_hand > 0 && (!latest || age(latest) > SLOW_AFTER_DAYS);
    }),
    aging,
    value: value === null ? null : aed(value),
  };
}
