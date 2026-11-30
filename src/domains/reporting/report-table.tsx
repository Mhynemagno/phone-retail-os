import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Cell } from "./csv";
import { CsvButton } from "./csv-button";

export type Col = { label: string; kind?: "text" | "int" | "aed" | "pct" };

const money = new Intl.NumberFormat("en-AE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const int = new Intl.NumberFormat("en-AE");

function show(v: Cell, kind: Col["kind"]) {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v !== "number") return v;
  if (kind === "aed") return money.format(v);
  if (kind === "pct") return `${v.toFixed(1)}%`;
  return int.format(v);
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/** A titled report table with a CSV download of exactly what is shown. */
export function ReportTable({ title, cols, rows, empty, period }: { title: string; cols: Col[]; rows: Cell[][]; empty: string; period: string }) {
  const id = `report-${slug(title)}`;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 id={id} className="font-medium">
          {title}
        </h2>
        {rows.length > 0 && (
          <CsvButton title={title} filename={`${slug(title)}-${period}.csv`} headers={cols.map((c) => c.label)} rows={rows} />
        )}
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                {cols.map((c) => (
                  <TableHead key={c.label} className={c.kind && c.kind !== "text" ? "text-right" : undefined}>
                    {c.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r, i) => (
                <TableRow key={i}>
                  {r.map((v, j) => (
                    <TableCell key={j} className={cols[j].kind && cols[j].kind !== "text" ? "text-right tabular-nums" : undefined}>
                      {show(v, cols[j].kind)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}
