import "server-only";
import { createClient } from "@/lib/supabase/server";

export type CatalogVariant = {
  id: string;
  sku: string;
  ramGb: number | null;
  storageGb: number | null;
  color: string | null;
  condition: string;
  tracking: "SERIALIZED" | "QUANTITY";
  imeiCount: number;
  defaultPrice: number;
  branchPrice: number | null;
  onHand: number;
  /** On hand across every branch the viewer can see (all of them for all-branch roles). */
  onHandAll: number;
  isActive: boolean;
};

const VARIANT_FIELDS =
  "id, sku, ram_gb, storage_gb, color, condition, tracking_method, imei_count, default_price, is_active, branch_prices(branch_id, price), branch_inventory(branch_id, on_hand)";

type RawVariant = {
  id: string; sku: string; ram_gb: number | null; storage_gb: number | null; color: string | null; condition: string;
  tracking_method: "SERIALIZED" | "QUANTITY"; imei_count: number; default_price: number; is_active: boolean;
  branch_prices: { branch_id: string; price: number }[]; branch_inventory: { branch_id: string; on_hand: number }[];
};

const toVariant = (v: RawVariant, branchId: string): CatalogVariant => ({
  id: v.id,
  sku: v.sku,
  ramGb: v.ram_gb,
  storageGb: v.storage_gb,
  color: v.color,
  condition: v.condition,
  tracking: v.tracking_method,
  imeiCount: v.imei_count,
  defaultPrice: Number(v.default_price),
  branchPrice: v.branch_prices.find((p) => p.branch_id === branchId)?.price ?? null,
  onHand: v.branch_inventory.find((i) => i.branch_id === branchId)?.on_hand ?? 0,
  onHandAll: v.branch_inventory.reduce((n, i) => n + i.on_hand, 0),
  isActive: v.is_active,
});

/** Models with their SKUs, prices and stock at this branch; `q` matches brand, model or SKU. */
export async function getCatalog(branchId: string, q: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("product_models")
    .select(`id, name, brands(name), product_variants(${VARIANT_FIELDS})`)
    .order("name");
  const needle = q.trim().toLowerCase();
  return (data ?? [])
    .map((m) => ({
      id: m.id,
      brand: m.brands?.name ?? "",
      name: m.name,
      variants: (m.product_variants as unknown as RawVariant[]).map((v) => toVariant(v, branchId)).sort((a, b) => a.sku.localeCompare(b.sku)),
    }))
    .filter((m) => !needle || `${m.brand} ${m.name} ${m.variants.map((v) => v.sku).join(" ")}`.toLowerCase().includes(needle))
    .sort((a, b) => `${a.brand} ${a.name}`.localeCompare(`${b.brand} ${b.name}`));
}

export async function getModel(modelId: string, branchId: string) {
  const supabase = await createClient();
  const { data: m } = await supabase
    .from("product_models")
    .select(`id, name, specs, spec_source, spec_verified_at, brands(name), product_variants(${VARIANT_FIELDS})`)
    .eq("id", modelId)
    .maybeSingle();
  if (!m) return null;
  return {
    id: m.id,
    brand: m.brands?.name ?? "",
    name: m.name,
    specs: m.specs as Record<string, unknown>,
    specSource: m.spec_source,
    specVerifiedAt: m.spec_verified_at,
    variants: (m.product_variants as unknown as RawVariant[]).map((v) => toVariant(v, branchId)).sort((a, b) => a.sku.localeCompare(b.sku)),
  };
}

export async function brandNames() {
  const supabase = await createClient();
  const { data } = await supabase.from("brands").select("name").order("name");
  return (data ?? []).map((b) => b.name);
}
