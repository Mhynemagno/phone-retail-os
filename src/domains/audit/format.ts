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

const show = (v: unknown) => (v === null || v === undefined ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));

/** "key: before → after" for every changed key; plain "key: value" when there is no before. Ids are left out. */
export function describeChange(before: unknown, after: unknown): string {
  const b = (before && typeof before === "object" ? before : {}) as Record<string, unknown>;
  const a = (after && typeof after === "object" ? after : {}) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !k.endsWith("_id") && k !== "id");
  return keys
    .filter((k) => !before || show(b[k]) !== show(a[k]))
    .map((k) => (before ? `${k}: ${show(b[k])} → ${show(a[k])}` : `${k}: ${show(a[k])}`))
    .join("; ");
}
