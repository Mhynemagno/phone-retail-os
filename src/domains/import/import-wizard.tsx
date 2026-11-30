"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { CsvButton } from "@/domains/reporting/csv-button";
import { importStockAction, type ImportReport } from "./actions";
import {
  type Field,
  FIELD_LABELS,
  FIELDS,
  guessMapping,
  MAX_FILE_BYTES,
  MAX_PAYLOAD_BYTES,
  MAX_ROWS,
  parseCsv,
  TEMPLATE_HEADERS,
  TEMPLATE_ROWS,
  toRows,
} from "./columns";

type Parsed = { fileName: string; data: unknown[][] };

async function readFile(file: File): Promise<unknown[][]> {
  if (/\.csv$/i.test(file.name)) return parseCsv(await file.text());
  // universal build: parses on the main thread (the browser build's web worker doesn't load under our bundler)
  const { readSheet } = await import("read-excel-file/universal");
  return (await readSheet(file)) as unknown[][];
}

const noop = () => () => {};

export function ImportWizard() {
  // A file picked before hydration would be lost: keep the picker disabled until the page is interactive.
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [mapping, setMapping] = useState<(Field | null)[]>([]);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onFile(file: File | undefined) {
    setParsed(null);
    setReport(null);
    setError(null);
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) return setError("That file is over 10 MB. Split it, or remove extra sheets and columns.");
    try {
      const data = await readFile(file);
      if (data.length < 2) return setError("The file needs a header row and at least one row of stock.");
      if (data.length - 1 > MAX_ROWS) return setError(`Split the file: at most ${MAX_ROWS.toLocaleString()} rows at a time.`);
      setParsed({ fileName: file.name, data });
      setMapping(guessMapping(data[0].map((h) => String(h ?? ""))));
      setKey(crypto.randomUUID());
    } catch {
      setError("We couldn't read that file. Use .xlsx or .csv (in Excel: Save As → CSV UTF-8).");
    }
  }

  async function run(commit: boolean) {
    if (!parsed) return;
    if (!mapping.includes("branch_code") || !mapping.includes("sku")) return setError("Choose which columns hold the branch code and the SKU.");
    const rows = toRows(parsed.data, mapping);
    if (new Blob([JSON.stringify(rows)]).size > MAX_PAYLOAD_BYTES) return setError("This file is too large to send in one go. Split it into smaller files.");
    setBusy(true);
    setError(null);
    try {
      const res = await importStockAction(rows, commit, parsed.fileName, key);
      if (!res.ok) setError(res.error);
      else setReport(res.report);
    } catch {
      setError("Connection problem. Try again: it won't be imported twice.");
    } finally {
      setBusy(false);
    }
  }

  const headers = parsed?.data[0].map((h) => String(h ?? "")) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="stock-file">Stock file (.xlsx or .csv)</Label>
          <input
            id="stock-file"
            type="file"
            accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="text-sm"
            disabled={!hydrated}
            onChange={(e) => onFile(e.target.files?.[0])}
          />
        </div>
        <CsvButton title="import template" filename="opening-stock-template.csv" headers={TEMPLATE_HEADERS} rows={TEMPLATE_ROWS} />
      </div>

      {parsed && !report?.committed && (
        <section aria-label="Columns" className="flex flex-col gap-2 rounded-lg border p-4 text-sm">
          <p className="font-medium">
            {parsed.fileName}: {(parsed.data.length - 1).toLocaleString()} rows. Check what each column holds.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {headers.map((h, i) => (
              <label key={i} className="flex items-center justify-between gap-2">
                <span className="truncate">
                  {h || `Column ${i + 1}`}{" "}
                  <span className="text-xs text-muted-foreground">e.g. {String(parsed.data[1]?.[i] ?? "")}</span>
                </span>
                <select
                  aria-label={`Column for ${h || `column ${i + 1}`}`}
                  className="h-8 rounded-md border bg-background px-2"
                  value={mapping[i] ?? ""}
                  onChange={(e) => {
                    const next = mapping.map((m) => (m === e.target.value ? null : m)); // one column per field
                    next[i] = (e.target.value || null) as Field | null;
                    setMapping(next);
                    setReport(null);
                  }}
                >
                  <option value="">Ignore</option>
                  {FIELDS.map((f) => (
                    <option key={f} value={f}>
                      {FIELD_LABELS[f]}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <Button type="button" className="self-start" disabled={busy} onClick={() => run(false)}>
            {busy ? "Checking…" : "Check file"}
          </Button>
        </section>
      )}

      {report && (
        <section aria-label="Check result" className="flex flex-col gap-3 rounded-lg border p-4 text-sm">
          <ul className="grid gap-1 sm:grid-cols-2">
            <li>Rows: {report.row_count}</li>
            <li>New products: {report.new_skus}</li>
            <li>Units: {report.units}</li>
            <li>Phones (by IMEI): {report.devices}</li>
            <li>Rows without a cost: {report.without_cost}</li>
            <li>Rows adding to stock already there: {report.adds_to_existing}</li>
          </ul>
          {report.error_count > 0 ? (
            <>
              <p role="alert" className="text-destructive">
                {report.error_count} problem(s) found. Nothing was imported. Fix these rows in your file and upload it again.
              </p>
              <CsvButton
                title="problems"
                filename="import-problems.csv"
                headers={["Row", "Column", "Problem"]}
                rows={report.errors.map((e) => [e.line, e.field, e.message])}
              />
              <table className="w-full text-left">
                <thead>
                  <tr>
                    <th className="py-1">Row</th>
                    <th>Column</th>
                    <th>Problem</th>
                  </tr>
                </thead>
                <tbody>
                  {report.errors.map((e, i) => (
                    <tr key={i} className="border-t">
                      <td className="py-1 tabular-nums">{e.line}</td>
                      <td>{e.field === "file" ? "File" : (FIELD_LABELS[e.field as Field] ?? e.field)}</td>
                      <td>{e.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : report.committed ? (
            <p role="status" className="text-emerald-700 dark:text-emerald-400">
              Imported {report.row_count} rows as opening stock.{" "}
              <Link href="/select-branch" className="underline underline-offset-4">
                Go to your branches
              </Link>
            </p>
          ) : (
            <>
              <p role="status">No problems found. Importing adds this stock as opening balances, recorded in each branch&apos;s stock history.</p>
              <Button type="button" className="self-start" disabled={busy} onClick={() => run(true)}>
                {busy ? "Importing…" : `Import ${report.row_count} rows`}
              </Button>
            </>
          )}
        </section>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
