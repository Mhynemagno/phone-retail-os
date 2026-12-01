"use server";

import { toRpcError } from "@/lib/rpc-errors";
import { createClient } from "@/lib/supabase/server";
import { roleInput, type RoleInput } from "./schema";

export type ActionResult = { ok: true } | { ok: false; error: string };

export async function saveRoleAction(roleId: string | null, input: RoleInput): Promise<ActionResult> {
  const parsed = roleInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Some of the information is missing or invalid." };
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_role", {
    p_role_id: roleId as string, // null creates a new role (generated types don't model nullable args)
    p_name: v.name,
    p_description: v.description,
    p_branch_scope: v.branchScope,
    p_max_discount_pct: v.maxDiscountPct,
    p_permissions: v.permissions,
  });
  if (error) {
    const e = toRpcError(error);
    return { ok: false, error: e.code === "invalid_input" ? "Check the details. Role names must be unique." : e.message };
  }
  return { ok: true };
}

export async function deleteRoleAction(roleId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_role", { p_role_id: roleId });
  return error ? { ok: false, error: toRpcError(error).message } : { ok: true };
}
