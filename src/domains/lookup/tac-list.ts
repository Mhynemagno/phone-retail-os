// The free phone-model list (plan 2026-12-01-free-tac-list): turns the public TAC list's CSV (Brand,TAC,SPECS) into
// clean rows for public.tac_models. Used by scripts/load-tac-list.mjs; no imports, so Node can run it directly.

export type TacModel = { tac: string; brand: string; model: string };

const SPECIAL: Record<string, string> = { IPHONE: "iPhone", IPAD: "iPad", ONEPLUS: "OnePlus", IQOO: "iQOO" };
const PLACEHOLDER = /^(n\/?a|unknown|test(ing|o)?(\s.*|\d*)?)$/i; // ~90 rows of the list name no real model

/** "GALAXY A16 5G" -> "Galaxy A16 5G": words with digits, and words of `keepUpTo` letters or fewer, stay as written. */
function tidy(text: string, keepUpTo: number): string {
  return text
    .split(/\s+/)
    .map((w) => SPECIAL[w.toUpperCase()] ?? (/\d/.test(w) || w.length <= keepUpTo ? w : w[0].toUpperCase() + w.slice(1).toLowerCase()))
    .join(" ");
}

function csvFields(line: string): string[] {
  const out: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted && c === '"' && line[i + 1] === '"') {
      field += '"';
      i++;
    } else if (c === '"') quoted = !quoted;
    else if (c === "," && !quoted) {
      out.push(field);
      field = "";
    } else field += c;
  }
  out.push(field);
  return out;
}

export function parseTacList(csv: string): TacModel[] {
  const seen = new Set<string>();
  const rows: TacModel[] = [];
  for (const line of csv.split(/\r?\n/).slice(1)) {
    const [rawBrand = "", rawTac = "", specs = ""] = csvFields(line);
    const brandUpper = rawBrand.trim().toUpperCase();
    const tac = rawTac.trim();
    if (!/^\d{6,8}$/.test(tac) || !brandUpper) continue;
    const parts = specs.split(",").map((p) => p.trim());
    let name = parts[0]?.toUpperCase() === brandUpper ? (parts[1] ?? "") : (parts[0] ?? "");
    if (name.toUpperCase().startsWith(brandUpper + " ")) name = name.slice(brandUpper.length + 1);
    const brand = tidy(brandUpper, 3).slice(0, 60);
    const model = tidy(name.trim(), 2).slice(0, 120);
    const padded = tac.padStart(8, "0");
    if (!model || PLACEHOLDER.test(model) || seen.has(padded)) continue;
    seen.add(padded);
    rows.push({ tac: padded, brand, model });
  }
  return rows;
}
