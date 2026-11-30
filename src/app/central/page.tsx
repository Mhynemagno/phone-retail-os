import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSessionContext } from "@/domains/org/session";
import { KpiGrid, salesKpis } from "@/domains/reporting/kpis";
import { getCentral } from "@/domains/reporting/queries";
import { AGE_BUCKETS, classifyStock, dubaiToday, LOW_STOCK_AT, parseFilters, SLOW_AFTER_DAYS, summarize, summarizeBy } from "@/domains/reporting/report";
import { ReportTable } from "@/domains/reporting/report-table";
import { STATUS_LABEL } from "@/domains/transfers/queries";

type SearchParams = Record<string, string | string[] | undefined>;

const pct = (m: number | null) => (m === null ? null : Math.round(m * 1000) / 10);
const dubaiDay = (iso: string | null) => (iso ? dubaiToday(new Date(iso)) : null);

async function Central({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [ctx, sp] = await Promise.all([getSessionContext(), searchParams]);
  if (!ctx) return null; // the layout redirects
  const today = dubaiToday();
  const parsed = parseFilters(sp, today);
  const f = parsed.filters;
  const branchName = new Map(ctx.branches.map((b) => [b.id, b.name]));
  const bn = (id: string) => branchName.get(id) ?? "";

  const form = (
    <form method="get" aria-label="Report filters" className="flex flex-wrap items-end gap-3 rounded-lg border p-3 text-sm">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="from">From</Label>
        <Input id="from" name="from" type="date" defaultValue={f.from} className="h-8" />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="to">To</Label>
        <Input id="to" name="to" type="date" defaultValue={f.to} className="h-8" />
      </div>
      {ctx.branches.length > 1 && (
        <fieldset className="flex flex-wrap items-center gap-3">
          <legend className="mb-1.5 text-sm font-medium">Branches (none ticked = all)</legend>
          {ctx.branches.map((b) => (
            <label key={b.id} className="flex items-center gap-1.5">
              <input type="checkbox" name="branch" value={b.id} defaultChecked={f.branchIds.includes(b.id)} className="size-4" />
              {b.name}
            </label>
          ))}
        </fieldset>
      )}
      <Button type="submit" size="sm">
        Apply
      </Button>
    </form>
  );

  if (!parsed.ok) return <>{form}<p role="alert" className="text-sm text-destructive">{parsed.error}</p></>;
  const data = await getCentral(f);
  if ("error" in data) return <>{form}<p role="alert" className="text-sm text-destructive">{data.error}</p></>;

  const period = `${f.from}_to_${f.to}`;
  const canFinancial = ctx.permissions.includes("reports.financial"); // takings and cash are financial reports
  const total = summarize(data.daily);
  const stock = classifyStock(data.stock, today);
  const brands = new Map<string, { units: number; net: number }>();
  for (const p of data.products) {
    const b = brands.get(p.brand) ?? { units: 0, net: 0 };
    brands.set(p.brand, { units: b.units + p.units, net: Math.round((b.net + p.net_sales) * 100) / 100 });
  }

  return (
    <>
      {form}
      <p className="text-sm text-muted-foreground">
        {f.from === f.to ? f.from : `${f.from} to ${f.to}`} · business dates in Dubai time · revenue by selling branch; returns on the day they happen
      </p>
      <KpiGrid label="Sales summary" items={salesKpis(total)} />
      {total.linesWithoutCost > 0 && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          {total.linesWithoutCost} sale line(s) have no recorded cost, so profit is overstated by their cost.
        </p>
      )}

      <ReportTable
        title="Sales by branch"
        period={period}
        empty="No sales in this period."
        cols={[{ label: "Branch" }, { label: "Sales", kind: "int" }, { label: "Units", kind: "int" }, { label: "Net sales", kind: "aed" },
               { label: "VAT", kind: "aed" }, { label: "Returns", kind: "aed" }, { label: "Gross profit", kind: "aed" }, { label: "Margin", kind: "pct" }]}
        rows={summarizeBy(data.daily, (r) => r.branch_id).map(([id, s]) =>
          [bn(id), s.salesCount, s.units, s.netSales, s.vat, s.returnsGross, s.grossProfit, pct(s.margin)])}
      />
      <ReportTable
        title="Sales by day"
        period={period}
        empty="No sales in this period."
        cols={[{ label: "Date" }, { label: "Sales", kind: "int" }, { label: "Units", kind: "int" }, { label: "Net sales", kind: "aed" },
               { label: "VAT", kind: "aed" }, { label: "Discounts", kind: "aed" }, { label: "Returns", kind: "aed" }, { label: "Gross profit", kind: "aed" }]}
        rows={summarizeBy(data.daily, (r) => r.business_date).map(([d, s]) =>
          [d, s.salesCount, s.units, s.netSales, s.vat, s.discounts, s.returnsGross, s.grossProfit])}
      />
      {canFinancial && (
        <>
        <ReportTable
          title="Daily cash"
          period={period}
          empty="No cash payments in this period."
          cols={[{ label: "Date" }, { label: "Branch" }, { label: "Cash received", kind: "aed" }, { label: "Cash refunded", kind: "aed" }, { label: "Cash due in drawer", kind: "aed" }]}
          rows={data.payments.filter((p) => p.method_code === "CASH").map((p) =>
            [p.business_date, bn(p.branch_id), p.received, p.refunded, Math.round((p.received - p.refunded) * 100) / 100])}
        />
        <ReportTable
          title="Payments by method"
          period={period}
          empty="No payments in this period."
          cols={[{ label: "Date" }, { label: "Branch" }, { label: "Method" }, { label: "Received", kind: "aed" }, { label: "Refunded", kind: "aed" }, { label: "Fees", kind: "aed" }]}
          rows={data.payments.map((p) => [p.business_date, bn(p.branch_id), p.method_name, p.received, p.refunded, p.fees])}
        />
        </>
      )}
      <ReportTable
        title="Best sellers"
        period={period}
        empty="Nothing sold in this period."
        cols={[{ label: "Brand" }, { label: "Model" }, { label: "SKU" }, { label: "Units", kind: "int" }, { label: "Net sales", kind: "aed" }]}
        rows={data.products.slice(0, 20).map((p) => [p.brand, p.model, p.sku, p.units, p.net_sales])}
      />
      <ReportTable
        title="Sales by brand"
        period={period}
        empty="Nothing sold in this period."
        cols={[{ label: "Brand" }, { label: "Units", kind: "int" }, { label: "Net sales", kind: "aed" }]}
        rows={[...brands].sort((a, b) => b[1].net - a[1].net).map(([b, v]) => [b, v.units, v.net])}
      />
      <ReportTable
        title="Staff sales"
        period={period}
        empty="No sales in this period."
        cols={[{ label: "Staff" }, { label: "Branch" }, { label: "Sales", kind: "int" }, { label: "Units", kind: "int" }, { label: "Net sales", kind: "aed" }, { label: "Discounts given", kind: "aed" }]}
        rows={data.staff.map((s) => [s.full_name, bn(s.branch_id), s.sales_count, s.units, s.net_sales, s.discounts])}
      />

      <h2 className="mt-2 text-lg font-semibold">Stock now</h2>
      <KpiGrid
        label="Stock summary"
        items={[
          { label: "Stock value at cost", value: stock.value, kind: "aed", hint: "Needs financial report and cost access" },
          { label: "Units on hand", value: data.stock.reduce((n, r) => n + r.on_hand, 0), kind: "int" },
          { label: `Low stock (≤ ${LOW_STOCK_AT} available)`, value: stock.low.length, kind: "int" },
          { label: `Slow movers (no sale in ${SLOW_AFTER_DAYS} days)`, value: stock.slow.length, kind: "int" },
        ]}
      />
      <ReportTable
        title="Low stock"
        period={today}
        empty="Nothing is low."
        cols={[{ label: "Branch" }, { label: "Product" }, { label: "SKU" }, { label: "Available", kind: "int" }, { label: "On hand", kind: "int" }]}
        rows={stock.low.map((r) => [bn(r.branch_id), `${r.brand} ${r.model}`, r.sku, r.available, r.on_hand])}
      />
      <ReportTable
        title="Slow movers"
        period={today}
        empty="No slow movers."
        cols={[{ label: "Branch" }, { label: "Product" }, { label: "SKU" }, { label: "On hand", kind: "int" }, { label: "Last sold" }]}
        rows={stock.slow.map((r) => [bn(r.branch_id), `${r.brand} ${r.model}`, r.sku, r.on_hand, dubaiDay(r.last_sold_at) ?? "Never"])}
      />
      <ReportTable
        title="Stock aging"
        period={today}
        empty="No stock on hand."
        cols={[{ label: "Days in stock" }, { label: "Units", kind: "int" }]}
        rows={data.stock.some((r) => r.on_hand > 0) ? [...AGE_BUCKETS, "unknown" as const].map((b) => [b === "unknown" ? "Unknown" : b, stock.aging[b]]) : []}
      />
      <ReportTable
        title="Pending transfers"
        period={today}
        empty="No transfers in progress."
        cols={[{ label: "Transfer" }, { label: "From" }, { label: "To" }, { label: "Status" }, { label: "Requested" }]}
        rows={data.transfers.map((t) => [`T-${String(t.number).padStart(6, "0")}`, bn(t.from_branch_id), bn(t.to_branch_id), STATUS_LABEL[t.status], dubaiDay(t.requested_at)])}
      />
      {data.integrity.length === 0 ? (
        <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">
          Stock check: every balance agrees with the stock movement history.
        </p>
      ) : (
        <ReportTable
          title="Stock check problems"
          period={today}
          empty=""
          cols={[{ label: "Branch" }, { label: "Variant" }, { label: "On hand", kind: "int" }, { label: "Movement total", kind: "int" }]}
          rows={data.integrity.map((r) => [bn(r.branch_id), r.variant_id, r.on_hand, r.ledger_sum])}
        />
      )}
    </>
  );
}

export default function CentralPage({ searchParams }: PageProps<"/central">) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Business Central</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading reports…</p>}>
        <Central searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
