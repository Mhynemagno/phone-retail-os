"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { toRpcError } from "@/lib/rpc-errors";
import { createClient } from "@/lib/supabase/server";

type Result = { ok: true } | { ok: false; error: string };
const invalid: Result = { ok: false, error: "Some of the information is missing or invalid." };

const company = z.object({ name: z.string().trim().min(2).max(120), vatPct: z.coerce.number().min(0).max(25) });

/** Company name and VAT rate. Past sales keep the rate they were sold at. */
export async function saveCompanyAction(values: z.input<typeof company>): Promise<Result> {
  const parsed = company.safeParse(values);
  if (!parsed.success) return invalid;
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_company_settings", {
    p_name: parsed.data.name,
    p_vat_rate: Math.round(parsed.data.vatPct * 100) / 10000,
  });
  if (error) return { ok: false, error: toRpcError(error).message };
  revalidatePath("/settings/company");
  return { ok: true };
}

const method = z.object({
  id: z.uuid().nullable(),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,20}$/),
  name: z.string().trim().min(1).max(40),
  feePct: z.coerce.number().min(0).max(100),
  isActive: z.boolean(),
});

/** Add a payment method, or change its name, fee or whether it's offered. Past payments keep their fee. */
export async function savePaymentMethodAction(values: z.input<typeof method>): Promise<Result> {
  const parsed = method.safeParse(values);
  if (!parsed.success) return invalid;
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_payment_method", {
    p_id: v.id as string,
    p_code: v.code,
    p_name: v.name,
    p_fee_pct: v.feePct,
    p_is_active: v.isActive,
  });
  if (error) return { ok: false, error: toRpcError(error).message };
  revalidatePath("/settings/company");
  return { ok: true };
}
