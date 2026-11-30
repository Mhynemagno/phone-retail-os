import "server-only";
import { createClient } from "@/lib/supabase/server";

const MOVEMENT: Record<string, string> = {
  OPENING: "Opening stock",
  RECEIPT: "Received",
  SALE: "Sold",
  RETURN: "Returned by customer",
  VOID: "Sale voided",
  TRANSFER_OUT: "Sent on a transfer",
  TRANSFER_IN: "Arrived on a transfer",
  ADJUSTMENT: "Adjusted / written off",
};
export const DEVICE_STATUS: Record<string, string> = {
  IN_STOCK: "In stock",
  RESERVED: "Reserved",
  IN_TRANSIT: "In transit",
  SOLD: "Sold",
  QUARANTINE: "Waiting for inspection",
  DAMAGED: "Damaged",
  WRITTEN_OFF: "Written off",
};

/** The device with this IMEI, if the signed-in person may see it (RLS decides). */
export async function findDeviceByImei(imei: string): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("device_identifiers").select("device_unit_id").eq("type", "IMEI").eq("value", imei).maybeSingle();
  return data?.device_unit_id ?? null;
}

/**
 * One phone's history. Every row is filtered by RLS: the device itself needs inventory.view where it is now, each
 * movement needs inventory.view at the branch it happened in, and the cost needs costs.view.
 */
export async function getDevice(deviceId: string, branches: { id: string; code: string; name: string }[]) {
  const supabase = await createClient();
  const [device, ids, cost, moves, names] = await Promise.all([
    supabase
      .from("device_units")
      .select("id, status, branch_id, created_at, product_variants(sku, product_models(name, brands(name)))")
      .eq("id", deviceId)
      .maybeSingle(),
    supabase.from("device_identifiers").select("type, value").eq("device_unit_id", deviceId).order("value"),
    supabase.from("device_unit_costs").select("acquisition_cost").eq("device_unit_id", deviceId).maybeSingle(),
    supabase
      .from("inventory_movements")
      .select("id, created_at, movement_type, qty_delta, branch_id, ref_type, ref_id, reason, actor_id")
      .eq("device_unit_id", deviceId)
      .order("created_at")
      .order("id"),
    supabase.rpc("company_branches"),
  ]);
  if (!device.data) return null;
  const returns = (moves.data ?? []).filter((m) => m.ref_type === "sale_return").map((m) => m.ref_id);
  const saleOfReturn = returns.length
    ? new Map(((await supabase.from("sale_returns").select("id, sale_id").in("id", returns)).data ?? []).map((r) => [r.id, r.sale_id]))
    : new Map<string, string>();
  const code = new Map(branches.map((b) => [b.id, b.code]));
  const branchName = new Map((names.data ?? []).map((b) => [b.id, b.name]));
  const link = (m: { branch_id: string; ref_type: string; ref_id: string }) => {
    const c = code.get(m.branch_id);
    if (!c) return null;
    const base = `/b/${encodeURIComponent(c)}`;
    switch (m.ref_type) {
      case "purchase_receipt":
        return { href: `${base}/inventory/receive/${m.ref_id}`, label: "Receipt" };
      case "sale":
      case "sale_void":
        return { href: `${base}/sales/${m.ref_id}`, label: "Sale" };
      case "sale_return": {
        const sale = saleOfReturn.get(m.ref_id);
        return sale ? { href: `${base}/sales/${sale}`, label: "Sale" } : null;
      }
      case "stock_transfer":
        return { href: `${base}/transfers/${m.ref_id}`, label: "Transfer" };
      default:
        return null;
    }
  };
  const v = device.data.product_variants;
  return {
    id: device.data.id,
    label: `${v?.product_models?.brands?.name ?? ""} ${v?.product_models?.name ?? ""}`.trim(),
    sku: v?.sku ?? "",
    status: DEVICE_STATUS[device.data.status] ?? device.data.status,
    branch: branchName.get(device.data.branch_id) ?? "",
    imeis: (ids.data ?? []).map((i) => i.value),
    cost: cost.data ? Number(cost.data.acquisition_cost) : null,
    timeline: (moves.data ?? []).map((m) => ({
      id: m.id,
      at: m.created_at,
      what: MOVEMENT[m.movement_type] ?? m.movement_type,
      change: m.qty_delta,
      branch: branchName.get(m.branch_id) ?? "",
      reason: m.reason,
      doc: link(m),
    })),
  };
}
