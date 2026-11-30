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
  // The database enforces the plan's staff limit too; checking first gives a clear message instead of an auth error.
  const sub = ctx.subscription;
  if (sub?.maxStaff != null && sub.staffUsed != null && sub.staffUsed >= sub.maxStaff) {
    return { ok: false, error: `Your ${sub.planName} plan allows ${sub.maxStaff} staff. Ask us to upgrade your plan to add more.` };
  }
  const h = await headers();
  const origin = h.get("origin") ?? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const admin = createAdminClient();
  const refused = { ok: false as const, error: "We couldn't invite that email. Check the address, or ask them to contact their company." };

  // 1) Create a brand-new account in this company. This fails for ANY existing email (confirmed or pending),
  //    so an invite can never take over or disturb someone else's account. (Generic error: don't reveal who exists.)
  const created = await admin.auth.admin.createUser({
    email: v.email,
    email_confirm: false,
    app_metadata: { organization_id: ctx.company.id, full_name: v.fullName },
    user_metadata: { full_name: v.fullName },
  });
  if (created.error || !created.data.user) {
    // Someone may have filled the last place meanwhile (the database enforces the limit).
    const { data: now } = await (await createClient()).rpc("my_subscription").maybeSingle();
    if (now?.max_staff != null && now.staff_used != null && now.staff_used >= now.max_staff) {
      return { ok: false, error: `Your ${now.plan_name} plan allows ${now.max_staff} staff. Ask us to upgrade your plan to add more.` };
    }
    return refused;
  }
  const userId = created.data.user.id;

  // 2) Role and branches go through assign_staff as the inviting user, so every safety rule applies.
  const supabase = await createClient();
  const assigned = await supabase.rpc("assign_staff", {
    p_user_id: userId,
    p_role_id: v.roleId,
    p_branch_ids: v.branchIds,
    p_is_active: true,
  });
  if (assigned.error) {
    await admin.auth.admin.deleteUser(userId); // only ever the account this call just created
    return { ok: false, error: toRpcError(assigned.error).message };
  }

  // 3) Only now send the email (re-invites the pending account we own).
  const sent = await admin.auth.admin.inviteUserByEmail(v.email, {
    data: { full_name: v.fullName },
    redirectTo: `${origin}/auth/confirm`,
  });
  if (sent.error || sent.data.user?.id !== userId) {
    await admin.auth.admin.deleteUser(userId);
    return { ok: false, error: "The invite email couldn't be sent. Please try again." };
  }
  return { ok: true };
}
