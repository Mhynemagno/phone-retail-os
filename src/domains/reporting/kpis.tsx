import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatAed } from "@/domains/sales/money";

export type Kpi = { label: string; value: number | null; kind: "aed" | "int" | "pct"; hint?: string };

const int = new Intl.NumberFormat("en-AE");

function show(k: Kpi) {
  if (k.value === null) return "—";
  if (k.kind === "aed") return formatAed(k.value);
  if (k.kind === "pct") return `${(k.value * 100).toFixed(1)}%`;
  return int.format(k.value);
}

export function KpiGrid({ label, items }: { label: string; items: Kpi[] }) {
  return (
    <ul aria-label={label} className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {items.map((k) => (
        <li key={k.label}>
          <Card size="sm">
            <CardHeader>
              <CardDescription>{k.label}</CardDescription>
              <CardTitle className="text-lg tabular-nums">{show(k)}</CardTitle>
            </CardHeader>
            {k.value === null && k.hint && <CardContent className="text-xs text-muted-foreground">{k.hint}</CardContent>}
          </Card>
        </li>
      ))}
    </ul>
  );
}

const HIDDEN = "Needs financial report and cost access";

/** The headline figures for a period, shared by Business Central and the branch home. */
export function salesKpis(s: {
  netSales: number; salesGross: number; vat: number; units: number; salesCount: number; discounts: number; returnsGross: number;
  grossProfit: number | null; margin: number | null; fees: number | null; contribution: number | null;
}): Kpi[] {
  return [
    { label: "Net sales", value: s.netSales, kind: "aed" },
    { label: "Sales incl. VAT", value: s.salesGross, kind: "aed" },
    { label: "VAT collected", value: s.vat, kind: "aed" },
    { label: "Units sold", value: s.units, kind: "int" },
    { label: "Sales", value: s.salesCount, kind: "int" },
    { label: "Discounts", value: s.discounts, kind: "aed" },
    { label: "Returns", value: s.returnsGross, kind: "aed" },
    { label: "Gross profit", value: s.grossProfit, kind: "aed", hint: HIDDEN },
    { label: "Margin", value: s.margin, kind: "pct", hint: HIDDEN },
    { label: "Payment fees", value: s.fees, kind: "aed", hint: "Needs financial report access" },
    { label: "Contribution after fees", value: s.contribution, kind: "aed", hint: HIDDEN },
  ];
}
