"use client";

import { Button } from "@/components/ui/button";
import { type Cell, toCsv } from "./csv";

export function CsvButton({ title, filename, headers, rows }: { title: string; filename: string; headers: string[]; rows: Cell[][] }) {
  function download() {
    // BOM so Excel opens UTF-8 (Arabic names) correctly.
    const url = URL.createObjectURL(new Blob(["﻿", toCsv(headers, rows)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <Button type="button" variant="outline" size="sm" onClick={download} aria-label={`Download ${title} as CSV`}>
      Download CSV
    </Button>
  );
}
