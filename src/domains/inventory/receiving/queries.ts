import "server-only";
import { createClient } from "@/lib/supabase/server";

export type CatalogVariant = {
  id: string;
  modelId: string;
  sku: string;
  label: string;
  brand: string;
  model: string;
  tracking: "SERIALIZED" | "QUANTITY";
  imeiCount: number;
};

export type ReceiptLine = {
  id: string;
  variantId: string;
  sku: string;
  label: string;
  tracking: "SERIALIZED" | "QUANTITY";
  quantity: number;
  unitCost: number | null;
  identifiers: Array<{ type: string; value: string }>;
};

export type Receipt = {
  id: string;
  branchId: string;
  status: "DRAFT" | "COMMITTED" | "CANCELLED";
  supplierName: string | null;
  reference: string | null;
  createdAt: string;
  lines: ReceiptLine[];
};

function variantLabel(v: {
  ram_gb: number | null;
  storage_gb: number | null;
  color: string | null;
  product_models: { name: string; brands: { name: string } | null } | null;
}) {
  const spec = [v.ram_gb && v.storage_gb ? `${v.ram_gb}/${v.storage_gb} GB` : null, v.color].filter(Boolean).join(" ");
  return `${v.product_models?.brands?.name ?? ""} ${v.product_models?.name ?? ""}${spec ? ` · ${spec}` : ""}`.trim();
}

const VARIANT_FIELDS = "id, model_id, sku, ram_gb, storage_gb, color, tracking_method, imei_count, product_models(name, brands(name))";

/** Active products of the company, for the "which product is this?" picker. */
export async function getReceivableCatalog(): Promise<CatalogVariant[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("product_variants").select(VARIANT_FIELDS).eq("is_active", true).order("sku");
  return (data ?? []).map((v) => ({
    id: v.id,
    modelId: v.model_id,
    sku: v.sku,
    label: variantLabel(v),
    brand: v.product_models?.brands?.name ?? "",
    model: v.product_models?.name ?? "",
    tracking: v.tracking_method,
    imeiCount: v.imei_count,
  }));
}

export async function getReceipts(branchId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("purchase_receipts")
    .select("id, status, supplier_name, reference, created_at, purchase_receipt_lines(quantity)")
    .eq("branch_id", branchId)
    .order("created_at", { ascending: false })
    .limit(50);
  return (data ?? []).map((r) => ({
    id: r.id,
    status: r.status,
    supplierName: r.supplier_name,
    reference: r.reference,
    createdAt: r.created_at,
    units: r.purchase_receipt_lines.reduce((n, l) => n + l.quantity, 0),
  }));
}

export async function getReceipt(receiptId: string): Promise<Receipt | null> {
  const supabase = await createClient();
  const { data: r } = await supabase
    .from("purchase_receipts")
    .select(
      `id, branch_id, status, supplier_name, reference, created_at,
       purchase_receipt_lines(id, variant_id, quantity, created_at,
         purchase_receipt_line_identifiers(type, value),
         product_variants(${VARIANT_FIELDS}))`,
    )
    .eq("id", receiptId)
    .maybeSingle();
  if (!r) return null;
  // Costs come through receipt_line_costs(): visible while entering a draft, or with costs.view (decision D4).
  const { data: costRows } = await supabase.rpc("receipt_line_costs", { p_receipt_id: receiptId });
  const costs = new Map((costRows ?? []).map((c) => [c.line_id, c.unit_cost === null ? null : Number(c.unit_cost)]));
  return {
    id: r.id,
    branchId: r.branch_id,
    status: r.status,
    supplierName: r.supplier_name,
    reference: r.reference,
    createdAt: r.created_at,
    lines: [...r.purchase_receipt_lines]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((l) => ({
        id: l.id,
        variantId: l.variant_id,
        sku: l.product_variants?.sku ?? "",
        label: l.product_variants ? variantLabel(l.product_variants) : "",
        tracking: l.product_variants?.tracking_method ?? "QUANTITY",
        quantity: l.quantity,
        unitCost: costs.get(l.id) ?? null,
        identifiers: l.purchase_receipt_line_identifiers,
      })),
  };
}
