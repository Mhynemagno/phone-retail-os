import "server-only";
import { createClient } from "@/lib/supabase/server";

export const STATUS_LABEL: Record<string, string> = {
  REQUESTED: "Requested",
  APPROVED: "Approved",
  DISPATCHED: "In transit",
  PARTIALLY_RECEIVED: "Partially received",
  RECEIVED: "Received",
  CANCELLED: "Cancelled",
  CLOSED: "Closed",
};

export async function companyBranches() {
  const supabase = await createClient();
  const { data } = await supabase.rpc("company_branches");
  return data ?? [];
}

export async function listTransfers(branchId: string) {
  const supabase = await createClient();
  const [{ data }, branches] = await Promise.all([
    supabase
      .from("stock_transfers")
      .select("id, number, from_branch_id, to_branch_id, status, requested_at, stock_transfer_items(quantity_requested)")
      .or(`from_branch_id.eq.${branchId},to_branch_id.eq.${branchId}`)
      .order("requested_at", { ascending: false })
      .limit(100),
    companyBranches(),
  ]);
  const name = new Map(branches.map((b) => [b.id, b.name]));
  return (data ?? []).map((t) => ({
    id: t.id,
    number: t.number,
    direction: t.from_branch_id === branchId ? ("out" as const) : ("in" as const),
    otherBranch: name.get(t.from_branch_id === branchId ? t.to_branch_id : t.from_branch_id) ?? "",
    status: t.status,
    requestedAt: t.requested_at,
    units: t.stock_transfer_items.reduce((n, i) => n + i.quantity_requested, 0),
  }));
}

export async function getTransfer(id: string) {
  const supabase = await createClient();
  const [{ data: t }, branches] = await Promise.all([
    supabase
      .from("stock_transfers")
      .select(
        `id, number, from_branch_id, to_branch_id, status, note, requested_at, dispatched_at, close_reason, returned_to_source, cancel_reason,
         stock_transfer_items(id, variant_id, quantity_requested, quantity_dispatched, quantity_received,
           product_variants(sku, tracking_method, product_models(name, brands(name))))`,
      )
      .eq("id", id)
      .maybeSingle(),
    companyBranches(),
  ]);
  if (!t) return null;
  const name = new Map(branches.map((b) => [b.id, b.name]));
  return {
    ...t,
    fromName: name.get(t.from_branch_id) ?? "",
    toName: name.get(t.to_branch_id) ?? "",
    items: t.stock_transfer_items.map((i) => ({
      id: i.id,
      variantId: i.variant_id,
      sku: i.product_variants?.sku ?? "",
      label: `${i.product_variants?.product_models?.brands?.name ?? ""} ${i.product_variants?.product_models?.name ?? ""}`.trim(),
      serialized: i.product_variants?.tracking_method === "SERIALIZED",
      requested: i.quantity_requested,
      dispatched: i.quantity_dispatched,
      received: i.quantity_received,
    })),
  };
}
