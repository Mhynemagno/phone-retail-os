import type { Permission } from "../permissions";
import type { Branch, BranchScope } from "../session";

// UI mirror of the database safety rules (save_role / assign_staff). The database is the real gate;
// these only decide which options to offer.
export type RoleOption = {
  id: string;
  name: string;
  scope: BranchScope;
  maxDiscountPct: number;
  isOwnerRole: boolean;
  permissions: Permission[];
};

export type Me = {
  permissions: readonly Permission[];
  role: { scope: BranchScope; maxDiscountPct: number; isOwnerRole: boolean } | null;
  branches: Branch[];
};

const RANK: Record<BranchScope, number> = { SINGLE: 1, MULTIPLE: 2, ALL: 3 };
export const scopeRank = (s: BranchScope) => RANK[s];

function withinMe(me: Me, r: Pick<RoleOption, "scope" | "permissions">) {
  if (!me.role) return false;
  const mine = new Set(me.permissions);
  return r.permissions.every((p) => mine.has(p)) && scopeRank(r.scope) <= scopeRank(me.role.scope);
}

export function assignableRoles(me: Me, roles: RoleOption[]): RoleOption[] {
  return roles.filter(
    (r) =>
      withinMe(me, r) &&
      r.maxDiscountPct <= (me.role?.maxDiscountPct ?? 0) &&
      (!r.isOwnerRole || !!me.role?.isOwnerRole),
  );
}

export function assignableBranches(me: Me): Branch[] {
  return me.branches;
}

/** Can `me` edit this role definition? (Owner role never; otherwise only roles within my own reach.) */
export function canEditRole(me: Me, role: RoleOption): boolean {
  return !role.isOwnerRole && withinMe(me, role) && role.maxDiscountPct <= (me.role?.maxDiscountPct ?? 0);
}
