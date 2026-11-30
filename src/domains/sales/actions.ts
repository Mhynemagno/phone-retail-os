"use server";

import { z } from "zod";
import { toRpcError } from "@/lib/rpc-errors";
import { createClient } from "@/lib/supabase/server";

const uuid = z.uuid();
const items = z
  .array(
    z.object({
      variant_id: uuid,
      device_unit_id: uuid.optional(),
      quantity: z.number().int().min(1).max(1000),
      discount: z.number().min(0).max(1_000_000),
    }),
  )
  .min(1)
  .max(50);
const payments = z
  .array(z.object({ method_id: uuid, amount: z.number().positive().max(10_000_000), reference: z.string().max(120).optional() }))
  .min(1)
  .max(5);

export async function completeSaleAction(
  branchId: string,
  input: { items: z.infer<typeof items>; payments: z.infer<typeof payments>; customerName: string; idempotencyKey: string },
): Promise<{ ok: true; saleId: string } | { ok: false; error: string; code: string }> {
  const parsed = z
    .object({ items, payments, customerName: z.string().max(120), idempotencyKey: z.string().min(8).max(100) })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "Some of the information is missing or invalid.", code: "invalid_input" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("complete_sale", {
    p_branch_id: uuid.parse(branchId),
    p_items: parsed.data.items,
    p_payments: parsed.data.payments,
    p_customer_name: parsed.data.customerName,
    p_idempotency_key: parsed.data.idempotencyKey,
  });
  if (error || !data) {
    const e = toRpcError(error);
    return { ok: false, error: e.message, code: e.code };
  }
  return { ok: true, saleId: data };
}

type Result = { ok: true } | { ok: false; error: string };
const fail = (e: { message?: string } | null): Result => ({ ok: false, error: toRpcError(e).message });

export async function processReturnAction(
  saleId: string,
  input: { items: Array<{ sale_item_id: string; quantity: number }>; methodId: string; amount: number; reference: string; reason: string; key: string },
): Promise<Result> {
  const parsed = z
    .object({
      items: z.array(z.object({ sale_item_id: uuid, quantity: z.number().int().min(1) })).min(1).max(50),
      methodId: uuid,
      amount: z.number().positive(),
      reference: z.string().max(120),
      reason: z.string().trim().min(3).max(500),
      key: z.string().min(8).max(100),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: "Choose what to return, a refund method and a reason (3+ characters)." };
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("process_return", {
    p_sale_id: uuid.parse(saleId),
    p_items: v.items,
    p_refunds: [{ method_id: v.methodId, amount: v.amount, ...(v.reference ? { reference: v.reference } : {}) }],
    p_reason: v.reason,
    p_idempotency_key: v.key,
  });
  return error ? fail(error) : { ok: true };
}

export async function voidSaleAction(saleId: string, reason: string, key: string): Promise<Result> {
  if (reason.trim().length < 3) return { ok: false, error: "Give a reason (at least 3 characters)." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("void_sale", {
    p_sale_id: uuid.parse(saleId),
    p_reason: reason.trim(),
    p_idempotency_key: z.string().min(8).max(100).parse(key),
  });
  return error ? fail(error) : { ok: true };
}
