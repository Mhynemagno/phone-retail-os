import { notFound } from "next/navigation";
import { listPermissions, listRoles } from "@/domains/org/admin";
import { RoleForm } from "@/domains/org/roles/role-form";
import { getSessionContext } from "@/domains/org/session";
import { canEditRole } from "@/domains/org/staff/assignable";

/** Shared loader for /settings/roles/new and /settings/roles/[roleId]. */
export async function RoleEditor({ roleId }: { roleId: string | null }) {
  const ctx = await getSessionContext();
  if (!ctx?.role || !ctx.permissions.includes("roles.manage")) notFound();
  const [roles, permissions] = await Promise.all([roleId ? listRoles() : Promise.resolve([]), listPermissions()]);
  const role = roleId ? roles.find((r) => r.id === roleId) : null;
  if (roleId && !role) notFound();

  const me = { permissions: ctx.permissions, scope: ctx.role.scope, maxDiscountPct: ctx.role.maxDiscountPct };
  const readOnly = role ? !canEditRole(ctx, role) : false;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">{role ? role.name : "New role"}</h1>
        {role?.isOwnerRole && <p className="text-sm text-muted-foreground">The Owner role always has every permission and can&apos;t be changed.</p>}
        {role && readOnly && !role.isOwnerRole && (
          <p className="text-sm text-muted-foreground">This role has access you don&apos;t have, so you can view it but not change it.</p>
        )}
      </div>
      <RoleForm
        roleId={role?.id ?? null}
        initial={{
          name: role?.name ?? "",
          description: role?.description ?? "",
          branchScope: role?.scope ?? "SINGLE",
          maxDiscountPct: role?.maxDiscountPct ?? 0,
          permissions: role?.permissions ?? [],
        }}
        permissions={permissions}
        me={me}
        readOnly={readOnly}
        canDelete={!!role && !readOnly}
      />
    </div>
  );
}
