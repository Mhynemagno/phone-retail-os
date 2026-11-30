"use server";

import { z } from "zod";
import { toRpcError } from "@/lib/rpc-errors";
import { createClient } from "@/lib/supabase/server";
import { adjustInput, type AdjustInput } from "./adjust-schema";

export async function adjustStockAction(
  branchId: string,
  input: AdjustInput,
  idempotencyKey: string,
): Promise<{ ok: true; onHand: number } | { ok: false; error: string }> {
  const parsed = adjustInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Some of the information is missing or invalid." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("adjust_stock", {
    p_branch_id: z.uuid().parse(branchId),
    p_variant_id: parsed.data.variantId,
    p_qty_delta: parsed.data.change,
    p_reason: parsed.data.reason,
    p_idempotency_key: z.string().min(8).max(100).parse(idempotencyKey),
  });
  if (error) return { ok: false, error: toRpcError(error).message };
  const { data } = await supabase
    .from("branch_inventory")
    .select("on_hand")
    .eq("branch_id", branchId)
    .eq("variant_id", parsed.data.variantId)
    .single();
  return { ok: true, onHand: data?.on_hand ?? 0 };
}

export async function releaseQuarantineAction(
  branchId: string,
  input: { variantId: string; deviceId: string | null; quantity: number; restock: boolean; reason: string; key: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = z
    .object({
      variantId: z.uuid(),
      deviceId: z.uuid().nullable(),
      quantity: z.number().int().min(1),
      restock: z.boolean(),
      reason: z.string().trim().min(3, "Give a reason (at least 3 characters).").max(500),
      key: z.string().min(8).max(100),
    })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Some of the information is missing or invalid." };
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("release_quarantine", {
    p_branch_id: z.uuid().parse(branchId),
    p_variant_id: v.variantId,
    p_device_unit_id: v.deviceId as string,
    p_quantity: v.quantity,
    p_restock: v.restock,
    p_reason: v.reason,
    p_idempotency_key: v.key,
  });
  return error ? { ok: false, error: toRpcError(error).message } : { ok: true };
}
