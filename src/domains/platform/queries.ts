import "server-only";
import { createClient } from "@/lib/supabase/server";

/** Platform admins (us, not a company) record payments and plan changes. */
export async function isPlatformAdmin(): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("am_platform_admin");
  return data === true;
}

export async function platformCompanies() {
  const supabase = await createClient();
  const [companies, plans] = await Promise.all([
    supabase.rpc("platform_companies"),
    supabase.from("plans").select("code, name, monthly_price, max_branches, max_staff").order("sort"),
  ]);
  if (companies.error) return null;
  return { companies: companies.data ?? [], plans: plans.data ?? [] };
}
