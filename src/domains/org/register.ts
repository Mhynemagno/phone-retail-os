import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { signupMetadata } from "./signup";

/**
 * Create the signed-in founder's company once their email is confirmed. Idempotent, and a no-op for anyone
 * who already belongs to a company (staff, invitees) or didn't sign up as a founder. Returns an error message or null.
 */
export async function finishRegistration(): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email_confirmed_at) return null;
  const meta = signupMetadata.safeParse(user.user_metadata);
  if (!meta.success) return null;
  const { data: profile } = await supabase.from("profiles").select("id").eq("id", user.id).maybeSingle();
  if (profile) return null;

  const admin = createAdminClient();
  const { data: orgId, error } = await admin.rpc("register_company", {
    p_user_id: user.id,
    p_full_name: meta.data.full_name,
    p_company: meta.data.company_name,
    p_branch_code: meta.data.branch_code,
    p_branch_name: meta.data.branch_name,
  });
  if (error || !orgId) return "We couldn't set up your company. Please try again.";
  // Keep app_metadata in step with the profile, as invites do (only the service role can set it).
  await admin.auth.admin.updateUserById(user.id, { app_metadata: { organization_id: orgId, full_name: meta.data.full_name } });
  return null;
}
