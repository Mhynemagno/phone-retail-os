import "server-only";
import { createClient } from "@/lib/supabase/server";

export type PosVariant = { id: string; sku: string; label: string; tracking: "SERIALIZED" | "QUANTITY"; price: number };
export type PaymentMethod = { id: string; code: string; name: string };

const label = (v: { ram_gb: number | null; storage_gb: number | null; color: string | null; product_models: { name: string; brands: { name: string } | null } | null }) =>
  `${v.product_models?.brands?.name ?? ""} ${v.product_models?.name ?? ""}${v.ram_gb && v.storage_gb ? ` ${v.ram_gb}/${v.storage_gb} GB` : ""}${v.color ? ` ${v.color}` : ""}`.trim();

/** What the POS needs to display a cart. Prices here are for display only; complete_sale re-reads them. */
export async function getPosCatalog(branchId: string) {
  const supabase = await createClient();
  const [variants, prices, methods, org] = await Promise.all([
    supabase
      .from("product_variants")
      .select("id, sku, ram_gb, storage_gb, color, tracking_method, default_price, product_models(name, brands(name))")
      .eq("is_active", true),
    supabase.from("branch_prices").select("variant_id, price").eq("branch_id", branchId),
    supabase.from("payment_methods").select("id, code, name").eq("is_active", true).order("name"),
    supabase.from("organizations").select("vat_rate").single(),
  ]);
  const branchPrice = new Map((prices.data ?? []).map((p) => [p.variant_id, Number(p.price)]));
  return {
    variants: (variants.data ?? []).map(
      (v): PosVariant => ({
        id: v.id,
        sku: v.sku,
        label: label(v),
        tracking: v.tracking_method,
        price: branchPrice.get(v.id) ?? Number(v.default_price),
      }),
    ),
    methods: (methods.data ?? []) as PaymentMethod[],
    vatRate: Number(org.data?.vat_rate ?? 0.05),
  };
}

export async function getSales(branchId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("sales")
    .select("id, number, created_at, cashier_id, gross_total, status, sale_items(quantity)")
    .eq("branch_id", branchId)
    .order("created_at", { ascending: false })
    .limit(100);
  const rows = data ?? [];
  const ids = [...new Set(rows.map((r) => r.cashier_id))];
  const { data: people } = ids.length ? await supabase.from("profiles").select("id, full_name").in("id", ids) : { data: [] };
  const names = new Map((people ?? []).map((p) => [p.id, p.full_name]));
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    createdAt: r.created_at,
    cashier: names.get(r.cashier_id) ?? "—",
    items: r.sale_items.reduce((n, i) => n + i.quantity, 0),
    total: Number(r.gross_total),
    status: r.status,
  }));
}

export async function getSale(saleId: string) {
  const supabase = await createClient();
  const { data: s } = await supabase
    .from("sales")
    .select(
      `id, number, branch_id, status, created_at, cashier_id, customer_name, vat_rate, subtotal, discount_total, net_total, vat_total, gross_total, void_reason,
       sale_items(id, variant_id, device_unit_id, quantity, unit_price, discount_amount, gross_amount, returned_quantity, identifiers,
         product_variants(sku, ram_gb, storage_gb, color, product_models(name, brands(name)))),
       payments(id, method_id, kind, amount, reference, status, created_at, payment_methods(name))`,
    )
    .eq("id", saleId)
    .maybeSingle();
  if (!s) return null;
  const { data: cashier } = await supabase.from("profiles").select("full_name").eq("id", s.cashier_id).maybeSingle();
  // Refunds can only go back the way the customer paid, up to what is left on each method.
  const byMethod = new Map<string, { id: string; name: string; refundable: number }>();
  for (const p of s.payments) {
    const m = byMethod.get(p.method_id) ?? { id: p.method_id, name: p.payment_methods?.name ?? "", refundable: 0 };
    m.refundable = Math.round((m.refundable + (p.kind === "SALE" ? 1 : -1) * Number(p.amount)) * 100) / 100;
    byMethod.set(p.method_id, m);
  }
  return {
    ...s,
    refundMethods: [...byMethod.values()].filter((m) => m.refundable > 0),
    cashierName: cashier?.full_name ?? null,
    items: s.sale_items.map((i) => ({
      ...i,
      label: i.product_variants ? label(i.product_variants) : "",
      sku: i.product_variants?.sku ?? "",
      identifiers: i.identifiers, // snapshotted at sale time (warranty), independent of the device's current branch
    })),
  };
}
