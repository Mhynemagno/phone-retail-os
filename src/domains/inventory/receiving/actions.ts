"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { toRpcError } from "@/lib/rpc-errors";
import { providerFromEnv, type ModelGuess } from "@/domains/lookup/external/providers";
import { luhnValid } from "@/domains/lookup/identifiers";
import { createClient } from "@/lib/supabase/server";

export type Result<T = undefined> = { ok: true; data: T } | { ok: false; error: string; code?: string };

const fail = (e: { message?: string } | null): Result<never> => {
  const r = toRpcError(e);
  return { ok: false, error: r.message, code: r.code };
};

const uuid = z.uuid();
const cost = z.number().min(0).max(1_000_000).nullable();

export type LookupResult =
  | { match: "device"; device_id: string; variant_id: string; branch_id: string | null; status: string }
  | { match: "variant"; variant_id: string; via: string }
  | { match: "model"; model_id: string; variant_ids: string[]; via: string }
  | { match: "none"; kind: "IMEI" | "GTIN" | "TEXT" };

export async function startReceiptAction(branchId: string, branchCode: string, form: FormData) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_receipt", {
    p_branch_id: uuid.parse(branchId),
    p_supplier_name: String(form.get("supplier") ?? ""),
    p_reference: String(form.get("reference") ?? ""),
  });
  if (error || !data) throw new Error(toRpcError(error).message);
  redirect(`/b/${encodeURIComponent(branchCode)}/inventory/receive/${data}`);
}

export async function lookupAction(value: string): Promise<Result<LookupResult>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("lookup_identifier", { p_value: z.string().min(1).max(64).parse(value) });
  return error ? fail(error) : { ok: true, data: data as LookupResult };
}

export async function addItemAction(
  receiptId: string,
  variantId: string,
  identifiers: string[],
  unitCost: number | null,
): Promise<Result<string>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_receipt_item", {
    p_receipt_id: uuid.parse(receiptId),
    p_variant_id: uuid.parse(variantId),
    p_identifiers: z.array(z.string().max(64)).max(2).parse(identifiers),
    p_unit_cost: cost.parse(unitCost) as number, // null = not costed yet
  });
  return error ? fail(error) : { ok: true, data: data as string };
}

export async function addIdentifierAction(lineId: string, identifier: string): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_receipt_identifier", {
    p_line_id: uuid.parse(lineId),
    p_identifier: z.string().max(64).parse(identifier),
  });
  return error ? fail(error) : { ok: true, data: undefined };
}

export async function setLineAction(lineId: string, quantity: number, unitCost: number | null): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_receipt_line", {
    p_line_id: uuid.parse(lineId),
    p_quantity: z.number().int().min(0).max(10_000).parse(quantity),
    p_unit_cost: cost.parse(unitCost) as number,
  });
  return error ? fail(error) : { ok: true, data: undefined };
}

export async function removeLineAction(lineId: string): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_receipt_line", { p_line_id: uuid.parse(lineId) });
  return error ? fail(error) : { ok: true, data: undefined };
}

export async function mapIdentifierAction(
  kind: "TAC" | "GTIN" | "MODEL_NUMBER",
  value: string,
  variantId: string,
): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("map_identifier", {
    p_kind: kind,
    p_value: z.string().min(1).max(64).parse(value),
    p_variant_id: uuid.parse(variantId),
    p_model_id: null as unknown as string,
  });
  return error ? fail(error) : { ok: true, data: undefined };
}

export async function commitReceiptAction(receiptId: string, idempotencyKey: string): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("commit_receipt", {
    p_receipt_id: uuid.parse(receiptId),
    p_idempotency_key: z.string().min(8).max(100).parse(idempotencyKey),
  });
  return error ? fail(error) : { ok: true, data: undefined };
}

export async function cancelReceiptAction(receiptId: string): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_receipt", { p_receipt_id: uuid.parse(receiptId) });
  return error ? fail(error) : { ok: true, data: undefined };
}

/**
 * What model an unknown IMEI probably is, from an outside IMEI database (plan 2026-12-01-imei-lookup). Sends only the
 * TAC, stores nothing, counts against the company's daily allowance, and never blocks receiving: null on any problem.
 */
export async function suggestModelAction(imei: string): Promise<Result<ModelGuess | null>> {
  const provider = providerFromEnv(process.env);
  if (!provider || !/^\d{15}$/.test(imei) || !luhnValid(imei)) return { ok: true, data: null };
  const supabase = await createClient();
  const { data: allowed, error } = await supabase.rpc("take_external_lookup");
  if (error || !allowed) return { ok: true, data: null }; // not permitted, or today's allowance is used up
  const tac = imei.slice(0, 8);
  try {
    return { ok: true, data: await provider.lookup(tac, AbortSignal.timeout(4000)) };
  } catch (e) {
    console.error(JSON.stringify({ level: "warn", event: "imei_lookup_failed", provider: provider.name, tac, message: String(e).slice(0, 200) }));
    return { ok: true, data: null };
  }
}

