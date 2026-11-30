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
