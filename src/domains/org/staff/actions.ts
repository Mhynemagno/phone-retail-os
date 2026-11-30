"use server";

import { headers } from "next/headers";
import { toRpcError } from "@/lib/rpc-errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { ActionResult } from "../roles/actions";
import { getSessionContext } from "../session";
import { assignInput, inviteInput, type AssignInput, type InviteInput } from "./schema";

export async function assignStaffAction(userId: string, input: AssignInput): Promise<ActionResult> {
  const parsed = assignInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Some of the information is missing or invalid." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("assign_staff", {
    p_user_id: userId,
    p_role_id: parsed.data.roleId as string, // null unassigns
    p_branch_ids: parsed.data.branchIds,
    p_is_active: parsed.data.isActive,
  });
  return error ? { ok: false, error: toRpcError(error).message } : { ok: true };
}

export async function inviteStaffAction(input: InviteInput): Promise<ActionResult> {
  const parsed = inviteInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Some of the information is missing or invalid." };
  const ctx = await getSessionContext();
  if (!ctx?.company || !ctx.permissions.includes("staff.manage")) return { ok: false, error: toRpcError({ message: "forbidden" }).message };

  const v = parsed.data;
  const h = await headers();
  const origin = h.get("origin") ?? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const admin = createAdminClient();

  const invited = await admin.auth.admin.inviteUserByEmail(v.email, {
    data: { full_name: v.fullName },
    redirectTo: `${origin}/auth/confirm`,
  });
  if (invited.error || !invited.data.user) {
    return { ok: false, error: "We couldn't invite that email. It may already have an account." };
  }
  const userId = invited.data.user.id;

  // Joining the company is set server-side (app_metadata), which creates their profile; then the role and
  // branches go through assign_staff as the inviting user so every safety rule applies.
  const linked = await admin.auth.admin.updateUserById(userId, {
    app_metadata: { organization_id: ctx.company.id, full_name: v.fullName },
  });
  const supabase = await createClient();
  const assigned = linked.error
    ? { error: linked.error }
    : await supabase.rpc("assign_staff", {
        p_user_id: userId,
        p_role_id: v.roleId,
        p_branch_ids: v.branchIds,
        p_is_active: true,
      });
  if (assigned.error) {
    await admin.auth.admin.deleteUser(userId);
    return { ok: false, error: toRpcError(assigned.error).message };
  }
  return { ok: true };
}
