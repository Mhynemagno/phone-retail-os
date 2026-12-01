import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Permission } from "./permissions";
import type { Branch, BranchScope } from "./session";
import type { RoleOption } from "./staff/assignable";

export type PermissionInfo = { key: Permission; module: string; label: string; description: string; isSensitive: boolean };
export type RoleDetail = RoleOption & { description: string; staffCount: number };
export type StaffRow = {
  id: string;
  fullName: string;
  email: string;
  isActive: boolean;
  roleId: string | null;
  roleName: string | null;
  branches: Branch[];
};

export async function listPermissions(): Promise<PermissionInfo[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("permissions").select("key, module, label, description, is_sensitive");
  return (data ?? []).map((p) => ({
    key: p.key as Permission,
    module: p.module,
    label: p.label,
    description: p.description,
    isSensitive: p.is_sensitive,
  }));
}

export async function listRoles(): Promise<RoleDetail[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("roles")
    .select("id, name, description, branch_scope, max_discount_pct, is_owner_role, role_permissions(permission_key), profiles(count)")
    .order("is_owner_role", { ascending: false })
    .order("name");
  return (data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    scope: r.branch_scope as BranchScope,
    maxDiscountPct: Number(r.max_discount_pct),
    isOwnerRole: r.is_owner_role,
    permissions: r.role_permissions.map((p) => p.permission_key as Permission),
    staffCount: r.profiles[0]?.count ?? 0,
  }));
}

export async function listStaff(): Promise<StaffRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, email, is_active, role_id, roles(name), staff_branches(branches(id, code, name))")
    .order("full_name");
  return (data ?? []).map((p) => ({
    id: p.id,
    fullName: p.full_name,
    email: p.email ?? "",
    isActive: p.is_active,
    roleId: p.role_id,
    roleName: p.roles?.name ?? null,
    branches: p.staff_branches.flatMap((sb) => (sb.branches ? [sb.branches] : [])),
  }));
}

export async function getStaff(id: string): Promise<StaffRow | null> {
  return (await listStaff()).find((s) => s.id === id) ?? null;
}
