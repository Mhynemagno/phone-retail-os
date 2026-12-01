import "server-only";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { dubaiToday } from "@/domains/reporting/report";
import type { Permission } from "./permissions";

export type BranchScope = "SINGLE" | "MULTIPLE" | "ALL";
export type Branch = { id: string; code: string; name: string };

export type Subscription = {
  organizationName: string;
  status: "active" | "trial" | "lapsed";
  planCode: string | null;
  planName: string | null;
  monthlyPrice: number | null; // owners only
  maxBranches: number | null;
  maxStaff: number | null;
  branchesUsed: number;
  staffUsed: number | null; // owners and staff managers only
  trialEndsAt: string | null;
  /** Whole days left in the trial (0 on its last day); null when not on a trial. */
  trialDaysLeft: number | null;
  paidUntil: string | null;
  isOwner: boolean;
};

export type SessionContext = {
  userId: string;
  fullName: string;
  email: string;
  company: { id: string; name: string } | null;
  role: { id: string; name: string; scope: BranchScope; maxDiscountPct: number; isOwnerRole: boolean } | null;
  permissions: Permission[];
  branches: Branch[];
  /** The company's plan; answers even when the company has lapsed (then everything else is empty). */
  subscription: Subscription | null;
};

/** Who is signed in and what they may do. Null when signed out. Cached per request. */
export const getSessionContext = cache(async (): Promise<SessionContext | null> => {
  await connection(); // session reads (and token-expiry checks via Date.now) happen per request, never in a prerender
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) return null;

  const [profileRes, accessRes, branchesRes, subRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, email, organizations(id, name), roles(id, name, branch_scope, max_discount_pct, is_owner_role)")
      .eq("id", userId)
      .maybeSingle(),
    supabase.rpc("my_access").maybeSingle(),
    supabase.from("branches").select("id, code, name").order("code"),
    supabase.rpc("my_subscription").maybeSingle(),
  ]);
  const sub = subRes.data;

  const profile = profileRes.data;
  const role = profile?.roles;
  return {
    userId,
    fullName: profile?.full_name ?? "",
    email: profile?.email ?? String(claims.claims.email ?? ""),
    company: profile?.organizations ? { id: profile.organizations.id, name: profile.organizations.name } : null,
    role: role
      ? {
          id: role.id,
          name: role.name,
          scope: role.branch_scope,
          maxDiscountPct: Number(role.max_discount_pct),
          isOwnerRole: role.is_owner_role,
        }
      : null,
    permissions: (accessRes.data?.permissions ?? []) as Permission[],
    branches: branchesRes.data ?? [],
    subscription: sub
      ? {
          organizationName: sub.organization_name,
          status: sub.status as Subscription["status"],
          planCode: sub.plan_code,
          planName: sub.plan_name,
          monthlyPrice: sub.monthly_price,
          maxBranches: sub.max_branches,
          maxStaff: sub.max_staff,
          branchesUsed: sub.branches_used,
          staffUsed: sub.staff_used,
          trialEndsAt: sub.trial_ends_at,
          trialDaysLeft:
            sub.status === "trial" && sub.trial_ends_at
              ? Math.max(0, Math.round((Date.parse(dubaiToday(new Date(sub.trial_ends_at))) - Date.parse(dubaiToday())) / 86_400_000)) // Dubai calendar days
              : null,
          paidUntil: sub.paid_until,
          isOwner: sub.is_owner,
        }
      : null,
  };
});

/** Send people from a lapsed company to the billing page (the database already refuses them everything else). */
export function redirectIfLapsed(ctx: SessionContext) {
  if (ctx.subscription?.status === "lapsed") redirect("/billing");
}

/** A branch the signed-in user may access, by code (codes are unique per company; RLS scopes to the user). */
export async function getBranchByCode(code: string): Promise<Branch | null> {
  const ctx = await getSessionContext();
  return ctx?.branches.find((b) => b.code === code) ?? null;
}

/** The branch (by URL code) if the signed-in user holds `permission` there; otherwise renders the 404 page. */
export async function requireBranchPermission(code: string, permission: Permission) {
  const ctx = await getSessionContext();
  const branch = await getBranchByCode(decodeURIComponent(code));
  if (!ctx || !branch || !ctx.permissions.includes(permission)) notFound();
  return { ctx, branch };
}
