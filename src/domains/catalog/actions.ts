"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { specsInput } from "@/domains/assistant/specs";
import { SPEC_FORM } from "./spec-fields";
import { getSessionContext } from "@/domains/org/session";
import { toRpcError } from "@/lib/rpc-errors";
import { createClient } from "@/lib/supabase/server";

export type Result = { ok: true; id?: string } | { ok: false; error: string };

const fail = (error: { code?: string; message?: string } | null): Result => {
  if (error?.code === "23505") return { ok: false, error: "That name or SKU is already used." };
  if (error?.code === "42501") return { ok: false, error: toRpcError({ message: "forbidden" }).message };
  return { ok: false, error: toRpcError(error).message };
};
const invalid: Result = { ok: false, error: "Some of the information is missing or invalid." };

async function canManage() {
  return (await getSessionContext())?.permissions.includes("catalog.manage") ?? false;
}
/** Default prices, archiving and specs apply to every branch: all-branch roles only (the database enforces it too). */
async function canManageCompanyWide() {
  const ctx = await getSessionContext();
  return !!ctx?.permissions.includes("catalog.manage") && ctx.role?.scope === "ALL";
}

const blankToUndefined = (v: unknown) => (v === "" || v == null ? undefined : v);
const money = z.preprocess(blankToUndefined, z.coerce.number().min(0).max(10_000_000)).transform((n) => Math.round(n * 100) / 100);
const optionalInt = z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().int().min(1).max(16384).nullable());
const optionalText = (max: number) => z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.string().trim().max(max).nullable());
const CONDITIONS = ["NEW", "OPEN_BOX", "REFURBISHED", "USED"] as const;

const modelInput = z.object({ brand: z.string().trim().min(1).max(80), name: z.string().trim().min(1).max(120) });

/** A new model under a brand (the brand is created if it doesn't exist yet, matched case-insensitively). */
export async function createModelAction(values: z.input<typeof modelInput>): Promise<Result> {
  const parsed = modelInput.safeParse(values);
  if (!parsed.success) return invalid;
  if (!(await canManage())) return fail({ message: "forbidden" });
  const supabase = await createClient();
  const { brand, name } = parsed.data;
  const existing = await supabase.from("brands").select("id").ilike("name", brand.replace(/[%_*\\]/g, "\\$&")).maybeSingle();
  let brandId = existing.data?.id;
  if (!brandId) {
    const created = await supabase.from("brands").insert({ name: brand }).select("id").single();
    if (created.error) return fail(created.error);
    brandId = created.data.id;
  }
  const model = await supabase.from("product_models").insert({ brand_id: brandId, name }).select("id").single();
  if (model.error) return fail(model.error);
  revalidatePath("/b/[branchCode]/catalog", "page");
  return { ok: true, id: model.data.id };
}

const variantInput = z
  .object({
    modelId: z.uuid(),
    sku: z.string().trim().regex(/^\S{1,64}$/),
    ramGb: optionalInt,
    storageGb: optionalInt,
    color: optionalText(40),
    condition: z.enum(CONDITIONS),
    tracking: z.enum(["SERIALIZED", "QUANTITY"]),
    imeiCount: z.coerce.number().int().min(0).max(2),
    price: money,
  })
  .refine((v) => v.tracking === "SERIALIZED" || v.imeiCount === 0, { path: ["imeiCount"] });

export async function createVariantAction(values: z.input<typeof variantInput>): Promise<Result> {
  const parsed = variantInput.safeParse(values);
  if (!parsed.success) return invalid;
  if (!(await canManage())) return fail({ message: "forbidden" });
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from("product_variants").insert({
    model_id: v.modelId,
    sku: v.sku,
    ram_gb: v.ramGb,
    storage_gb: v.storageGb,
    color: v.color,
    condition: v.condition,
    tracking_method: v.tracking,
    imei_count: v.imeiCount,
    default_price: v.price,
  });
  if (error) return fail(error);
  revalidatePath("/b/[branchCode]/catalog", "layout");
  return { ok: true };
}

const updateInput = z.object({
  id: z.uuid(),
  price: money,
  color: optionalText(40),
  condition: z.enum(CONDITIONS),
  isActive: z.boolean(),
});

/** Company-wide: default price, colour, condition and archiving (all-branch roles). */
export async function updateVariantAction(values: z.input<typeof updateInput>): Promise<Result> {
  const parsed = updateInput.safeParse(values);
  if (!parsed.success) return invalid;
  if (!(await canManageCompanyWide())) return fail({ message: "forbidden" });
  const v = parsed.data;
  const supabase = await createClient();
  const updated = await supabase
    .from("product_variants")
    .update({ default_price: v.price, color: v.color, condition: v.condition, is_active: v.isActive })
    .eq("id", v.id)
    .select("id");
  if (updated.error) return fail(updated.error);
  if (!updated.data?.length) return fail({ message: "forbidden" });
  revalidatePath("/b/[branchCode]/catalog", "layout");
  return { ok: true };
}

const branchPriceInput = z.object({
  variantId: z.uuid(),
  branchId: z.uuid(),
  price: z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().min(0).max(10_000_000).nullable()),
});

/** This branch's price override; blank goes back to the default price. */
export async function setBranchPriceAction(values: z.input<typeof branchPriceInput>): Promise<Result> {
  const parsed = branchPriceInput.safeParse(values);
  if (!parsed.success) return invalid;
  if (!(await canManage())) return fail({ message: "forbidden" });
  const v = parsed.data;
  const supabase = await createClient();
  const res =
    v.price === null
      ? await supabase.from("branch_prices").delete().eq("branch_id", v.branchId).eq("variant_id", v.variantId).select("variant_id")
      : await supabase
          .from("branch_prices")
          .upsert({ branch_id: v.branchId, variant_id: v.variantId, price: Math.round(v.price * 100) / 100 })
          .select("variant_id");
  if (res.error) return fail(res.error);
  if (v.price !== null && !res.data?.length) return fail({ message: "forbidden" });
  revalidatePath("/b/[branchCode]/catalog", "layout");
  return { ok: true };
}

const specsForm = z.object({ modelId: z.uuid(), source: z.string().trim().min(3).max(200), specs: specsInput });

/** Verified specs for a model: every value is checked; saving records the source and today's date. */
export async function saveSpecsAction(values: z.input<typeof specsForm>): Promise<Result> {
  const parsed = specsForm.safeParse(values);
  if (!parsed.success) {
    const label = new Map(SPEC_FORM.map(([k, l]) => [k, l]));
    const fields = [...new Set(parsed.error.issues.map((i) => (i.path[0] === "source" ? "Source" : label.get(String(i.path[1])) ?? String(i.path.at(-1)))))];
    return { ok: false, error: `Check: ${fields.join(", ")}. Values must be in a realistic range, and the source is required.` };
  }
  if (!(await canManageCompanyWide())) return fail({ message: "forbidden" });
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("product_models")
    .update({ specs: parsed.data.specs, spec_source: parsed.data.source, spec_verified_at: new Date().toISOString() })
    .eq("id", parsed.data.modelId)
    .select("id");
  if (error) return fail(error);
  if (!data?.length) return fail({ message: "forbidden" });
  revalidatePath("/b/[branchCode]/catalog", "layout");
  return { ok: true };
}
