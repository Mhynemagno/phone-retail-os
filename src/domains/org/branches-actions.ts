"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { toRpcError } from "@/lib/rpc-errors";
import { createClient } from "@/lib/supabase/server";

const input = z.object({
  code: z.string().trim().regex(/^[A-Za-z0-9-]{1,20}$/),
  name: z.string().trim().min(1).max(80),
});

export async function createBranchAction(values: z.input<typeof input>): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = input.safeParse(values);
  if (!parsed.success) return { ok: false, error: "Enter a name, and a code using letters, numbers and dashes (e.g. DXB-03)." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_branch", { p_code: parsed.data.code, p_name: parsed.data.name });
  if (error) return { ok: false, error: toRpcError(error).message };
  revalidatePath("/settings/branches");
  return { ok: true };
}
