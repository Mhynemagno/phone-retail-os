// Opening-stock import: turning a spreadsheet into rows for import_opening_stock (Phase 6b plan).

export const FIELDS = [
  "branch_code", "sku", "brand", "model", "ram_gb", "storage_gb", "color", "tracking", "price", "quantity", "unit_cost", "imei", "imei2",
] as const;
export type Field = (typeof FIELDS)[number];
export type ImportRow = { line: number } & Partial<Record<Field, string>>;

export const FIELD_LABELS: Record<Field, string> = {
  branch_code: "Branch code",
  sku: "SKU",
  brand: "Brand",
  model: "Model",
  ram_gb: "RAM (GB)",
  storage_gb: "Storage (GB)",
  color: "Colour",
  tracking: "Tracking (serialized / quantity)",
  price: "Selling price",
  quantity: "Quantity",
  unit_cost: "Unit cost",
  imei: "IMEI",
  imei2: "IMEI 2",
};

export const MAX_ROWS = 5000; // measured locally: 5,000 phones check in ~0.5 s and import in ~1.6 s (limit 8 s)
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_PAYLOAD_BYTES = 3.5 * 1024 * 1024; // under the 4 MB server-action body limit (next.config.ts)

const ALIASES: Record<Field, string[]> = {
  branch_code: ["branch code", "branch", "store", "location", "shop"],
  sku: ["sku", "item code", "product code", "code", "barcode"],
  brand: ["brand", "make", "manufacturer"],
  model: ["model", "model name", "product", "product name", "description"],
  ram_gb: ["ram gb", "ram"],
  storage_gb: ["storage gb", "storage", "rom", "capacity"],
  color: ["color", "colour"],
  tracking: ["tracking", "tracked by", "type"],
  price: ["selling price", "price", "retail price", "sale price"],
  quantity: ["quantity", "qty", "stock", "on hand"],
  unit_cost: ["unit cost", "cost", "cost aed", "purchase price", "buying price"],
  imei: ["imei", "imei1", "imei 1"],
  imei2: ["imei2", "imei 2"],
};

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Best guess of which field each column holds; each field is used at most once. */
export function guessMapping(headers: string[]): (Field | null)[] {
  const used = new Set<Field>();
  return headers.map((h) => {
    const n = norm(h);
    const f = FIELDS.find((field) => !used.has(field) && ALIASES[field].includes(n));
    if (f) used.add(f);
    return f ?? null;
  });
}

/** A spreadsheet cell as text. Numbers stay exact (a 15-digit IMEI is well inside a double's precision). */
export function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).trim();
}

/** Mapped rows, numbered as in the spreadsheet (header = row 1); blank rows are skipped. */
export function toRows(data: unknown[][], mapping: (Field | null)[]): ImportRow[] {
  const rows: ImportRow[] = [];
  data.slice(1).forEach((cells, i) => {
    const texts = cells.map(cellText);
    if (texts.every((t) => t === "")) return;
    const row: ImportRow = { line: i + 2 };
    mapping.forEach((f, j) => {
      if (f) row[f] = texts[j] ?? "";
    });
    rows.push(row);
  });
  return rows;
}

/** RFC 4180 CSV → rows of cells (handles quotes, CRLF and a UTF-8 BOM). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  const endRow = () => {
    row.push(cell);
    rows.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      endRow();
    } else cell += c;
  }
  if (cell !== "" || row.length > 0) endRow();
  return rows;
}

export const TEMPLATE_HEADERS = FIELDS.map((f) => f);
export const TEMPLATE_ROWS = [
  ["DXB-01", "RN14C-4-128-BLK", "Xiaomi", "Redmi 14C", "4", "128", "Black", "quantity", "349", "12", "260", "", ""],
  ["DXB-01", "SM-A055-4-64-BLK", "Samsung", "Galaxy A05", "4", "64", "Black", "serialized", "289", "", "210", "356938035643809", ""],
];
