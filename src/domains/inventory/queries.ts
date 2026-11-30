import "server-only";
import { createClient } from "@/lib/supabase/server";

export type StockRow = {
  variantId: string;
  sku: string;
  brand: string;
  model: string;
  ramGb: number | null;
  storageGb: number | null;
  color: string | null;
  tracking: "SERIALIZED" | "QUANTITY";
  onHand: number;
  reserved: number;
  quarantined: number;
  available: number;
};

export async function getBranchStock(branchId: string): Promise<StockRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("branch_inventory")
    .select(
      "on_hand, reserved, quarantined, product_variants(id, sku, ram_gb, storage_gb, color, tracking_method, product_models(name, brands(name)))",
    )
    .eq("branch_id", branchId)
    .gt("on_hand", 0);
  return (data ?? [])
    .flatMap((r) => {
      const v = r.product_variants;
      if (!v) return [];
      return [
        {
          variantId: v.id,
          sku: v.sku,
          brand: v.product_models?.brands?.name ?? "",
          model: v.product_models?.name ?? "",
          ramGb: v.ram_gb,
          storageGb: v.storage_gb,
          color: v.color,
          tracking: v.tracking_method,
          onHand: r.on_hand,
          reserved: r.reserved,
          quarantined: r.quarantined,
          available: r.on_hand - r.reserved - r.quarantined,
        },
      ];
    })
    .sort((a, b) => `${a.brand} ${a.model} ${a.sku}`.localeCompare(`${b.brand} ${b.model} ${b.sku}`));
}

export type MovementRow = {
  id: number;
  at: string;
  type: string;
  qtyDelta: number;
  sku: string;
  reason: string | null;
  actor: string | null;
};

export async function getMovements(branchId: string, limit = 100): Promise<MovementRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("inventory_movements")
    .select("id, created_at, movement_type, qty_delta, reason, actor_id, product_variants(sku)")
    .eq("branch_id", branchId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit);
  const rows = data ?? [];
  // Names only for people the viewer may see (RLS on profiles); others stay anonymous.
  const actorIds = [...new Set(rows.map((r) => r.actor_id))];
  const { data: people } = actorIds.length
    ? await supabase.from("profiles").select("id, full_name").in("id", actorIds)
    : { data: [] };
  const names = new Map((people ?? []).map((p) => [p.id, p.full_name]));
  return rows.map((r) => ({
    id: r.id,
    at: r.created_at,
    type: r.movement_type,
    qtyDelta: r.qty_delta,
    sku: r.product_variants?.sku ?? "",
    reason: r.reason,
    actor: names.get(r.actor_id) ?? null,
  }));
}

export type QuarantineRow = {
  key: string;
  variantId: string;
  deviceId: string | null;
  sku: string;
  label: string;
  quantity: number;
  identifiers: string[];
};

/** Returned stock waiting for inspection: one row per device, or one row per quantity product. */
export async function getQuarantine(branchId: string): Promise<QuarantineRow[]> {
  const supabase = await createClient();
  const [{ data: balances }, { data: devices }] = await Promise.all([
    supabase
      .from("branch_inventory")
      .select("variant_id, quarantined, product_variants(sku, tracking_method, product_models(name, brands(name)))")
      .eq("branch_id", branchId)
      .gt("quarantined", 0),
    supabase.from("device_units").select("id, variant_id, device_identifiers(value)").eq("branch_id", branchId).eq("status", "QUARANTINE"),
  ]);
  return (balances ?? []).flatMap((b): QuarantineRow[] => {
    const v = b.product_variants;
    const label = `${v?.product_models?.brands?.name ?? ""} ${v?.product_models?.name ?? ""}`.trim();
    if (v?.tracking_method === "SERIALIZED") {
      return (devices ?? [])
        .filter((d) => d.variant_id === b.variant_id)
        .map((d) => ({
          key: d.id,
          variantId: b.variant_id,
          deviceId: d.id,
          sku: v.sku,
          label,
          quantity: 1,
          identifiers: d.device_identifiers.map((i) => i.value),
        }));
    }
    return [{ key: b.variant_id, variantId: b.variant_id, deviceId: null, sku: v?.sku ?? "", label, quantity: b.quarantined, identifiers: [] }];
  });
}
