import "server-only";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { Permission } from "./permissions";

export type BranchScope = "SINGLE" | "MULTIPLE" | "ALL";
export type Branch = { id: string; code: string; name: string };

export type SessionContext = {
  userId: string;
  fullName: string;
  email: string;
  company: { id: string; name: string } | null;
  role: { id: string; name: string; scope: BranchScope; maxDiscountPct: number; isOwnerRole: boolean } | null;
  permissions: Permission[];
  branches: Branch[];
};

/** Who is signed in and what they may do. Null when signed out. Cached per request. */
export const getSessionContext = cache(async (): Promise<SessionContext | null> => {
  await connection(); // session reads (and token-expiry checks via Date.now) happen per request, never in a prerender
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) return null;

  const [profileRes, accessRes, branchesRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, email, organizations(id, name), roles(id, name, branch_scope, max_discount_pct, is_owner_role)")
      .eq("id", userId)
      .maybeSingle(),
    supabase.rpc("my_access").maybeSingle(),
    supabase.from("branches").select("id, code, name").order("code"),
  ]);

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
  };
});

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
