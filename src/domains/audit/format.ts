// Turning audit rows into words (pure, tested).

export const ACTIONS: Record<string, string> = {
  adjust_stock: "Stock adjusted",
  approve_transfer: "Transfer approved",
  archive_product: "Product archived",
  assign_staff: "Staff role or branches changed",
  cancel_transfer: "Transfer cancelled",
  close_transfer: "Transfer closed",
  commit_receipt: "Stock received",
  complete_sale: "Sale",
  create_branch: "Branch added",
  delete_role: "Role deleted",
  dispatch_transfer: "Transfer dispatched",
  import_opening_stock: "Opening stock imported",
  map_identifier: "Barcode mapped",
  platform_set_subscription: "Subscription changed",
  process_return: "Return",
  receive_transfer: "Transfer received",
  register_company: "Company created",
  request_transfer: "Transfer requested",
  restore_product: "Product restored",
  save_company_settings: "Company settings changed",
  save_payment_method: "Payment method changed",
  save_role: "Role saved",
  set_branch_price: "Branch price changed",
  update_product: "Price changed",
  void_sale: "Sale voided",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** A value as people read it: known ids become names, unknown ids and empty lists disappear (undefined), lists are counted. */
function show(v: unknown, names: ReadonlyMap<string, string>): string | undefined {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string" && UUID.test(v)) return names.get(v);
  if (Array.isArray(v)) {
    if (v.length === 0) return undefined;
    if (v.every((x) => typeof x === "string" && names.has(x))) return v.map((x) => names.get(x)).join(", ");
    return v.every((x) => x && typeof x === "object") ? plural(v.length, "line") : String(v.length);
  }
  if (typeof v === "object") return JSON.stringify(v).slice(0, 80);
  return String(v);
}

/** "key: before → after" for every changed key; plain "key: value" when there is no before. Ids and empty lists are left out. */
export function describeChange(before: unknown, after: unknown, names: ReadonlyMap<string, string> = new Map()): string {
  const b = (before && typeof before === "object" ? before : {}) as Record<string, unknown>;
  const a = (after && typeof after === "object" ? after : {}) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !k.endsWith("_id") && k !== "id");
  const label = (k: string) => (k === "branch_ids" ? "branches" : k);
  const parts: string[] = [];
  for (const k of keys) {
    const was = show(b[k], names);
    const now = show(a[k], names);
    if (before) {
      if (was === now || (was === undefined && now === undefined)) continue;
      parts.push(`${label(k)}: ${was ?? "—"} → ${now ?? "—"}`);
    } else if (now !== undefined) {
      parts.push(`${label(k)}: ${now}`);
    }
  }
  return parts.join("; ");
}
