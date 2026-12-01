"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { toRpcError } from "@/lib/rpc-errors";
import { createClient } from "@/lib/supabase/server";

const date = z.union([z.literal(""), z.iso.date()]);
const input = z.object({ orgId: z.uuid(), plan: z.string().regex(/^[A-Z_]{2,20}$/), paidUntil: date, trialEndsOn: date });

/** Record a payment or plan change. Trials end at the end of the chosen Dubai day. */
export async function setSubscriptionAction(values: z.input<typeof input>): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = input.safeParse(values);
  if (!parsed.success) return { ok: false, error: "Some of the information is missing or invalid." };
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("platform_set_subscription", {
    p_org: v.orgId,
    p_plan: v.plan,
    p_paid_until: (v.paidUntil || null) as string,
    p_trial_ends_at: (v.trialEndsOn ? `${v.trialEndsOn}T23:59:59+04:00` : null) as string,
  });
  if (error) return { ok: false, error: toRpcError(error).message };
  revalidatePath("/platform");
  return { ok: true };
}
