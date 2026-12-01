"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { toRpcError } from "@/lib/rpc-errors";
import { createClient } from "@/lib/supabase/server";

type Result = { ok: true } | { ok: false; error: string };
const uuid = z.uuid();
const key = z.string().min(8).max(100);
const done = (error: { message?: string } | null): Result => (error ? { ok: false, error: toRpcError(error).message } : { ok: true });

export async function requestTransferAction(branchCode: string, idempotencyKey: string, form: FormData): Promise<Result> {
  const from = String(form.get("from") ?? "");
  const to = String(form.get("to") ?? "");
  const items = [...form.entries()]
    .filter(([k, v]) => k.startsWith("qty:") && Number(v) > 0)
    .map(([k, v]) => ({ variant_id: k.slice(4), quantity: Math.floor(Number(v)) }));
  if (!uuid.safeParse(from).success || !uuid.safeParse(to).success || from === to) {
    return { ok: false, error: "Choose two different branches." };
  }
  if (items.length === 0) return { ok: false, error: "Enter a quantity for at least one product." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("request_transfer", {
    p_from: from,
    p_to: to,
    p_items: items,
    p_note: String(form.get("note") ?? ""),
    p_idempotency_key: key.parse(idempotencyKey),
  });
  if (error || !data) return done(error);
  redirect(`/b/${encodeURIComponent(branchCode)}/transfers/${data}`);
}

export async function approveTransferAction(id: string): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("approve_transfer", { p_id: uuid.parse(id) });
  return done(error);
}

export async function cancelTransferAction(id: string, reason: string): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_transfer", { p_id: uuid.parse(id), p_reason: reason });
  return done(error);
}

export async function dispatchTransferAction(id: string, deviceIds: string[], idempotencyKey: string): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("dispatch_transfer", {
    p_id: uuid.parse(id),
    p_devices: z.array(uuid).max(500).parse(deviceIds),
    p_idempotency_key: key.parse(idempotencyKey),
  });
  return done(error);
}

export async function receiveTransferAction(
  id: string,
  items: Array<{ item_id: string; quantity: number }>,
  deviceIds: string[],
  idempotencyKey: string,
): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("receive_transfer", {
    p_id: uuid.parse(id),
    p_items: z.array(z.object({ item_id: uuid, quantity: z.number().int().positive() })).max(50).parse(items),
    p_devices: z.array(uuid).max(500).parse(deviceIds),
    p_idempotency_key: key.parse(idempotencyKey),
  });
  return done(error);
}

export async function closeTransferAction(
  id: string,
  items: { item_id: string; quantity: number }[],
  deviceIds: string[],
  reason: string,
): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("close_transfer", {
    p_id: uuid.parse(id),
    p_items: z.array(z.object({ item_id: uuid, quantity: z.number().int().positive() })).max(50).parse(items),
    p_devices: z.array(uuid).max(500).parse(deviceIds),
    p_reason: reason,
  });
  return done(error);
}
