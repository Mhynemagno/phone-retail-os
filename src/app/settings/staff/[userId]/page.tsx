import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getStaff, listRoles } from "@/domains/org/admin";
import { getSessionContext } from "@/domains/org/session";
import { assignableBranches, assignableRoles } from "@/domains/org/staff/assignable";
import { StaffForm } from "@/domains/org/staff/staff-form";

async function EditStaff({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  const ctx = await getSessionContext();
  if (!ctx?.permissions.includes("staff.manage") || userId === ctx.userId) notFound();
  const [staff, allRoles] = await Promise.all([getStaff(userId), listRoles()]);
  if (!staff) notFound();

  const roles = assignableRoles(ctx, allRoles);
  const myBranchIds = new Set(ctx.branches.map((b) => b.id));
  const canManage =
    (staff.roleId === null || roles.some((r) => r.id === staff.roleId)) &&
    (ctx.role?.scope === "ALL" || staff.branches.every((b) => myBranchIds.has(b.id)));

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">{staff.fullName || staff.email}</h1>
        <p className="text-sm text-muted-foreground">{staff.email}</p>
      </div>
      {canManage ? (
        <StaffForm
          mode="edit"
          userId={staff.id}
          initial={{
            fullName: staff.fullName,
            email: staff.email,
            roleId: staff.roleId,
            branchIds: staff.branches.map((b) => b.id),
            isActive: staff.isActive,
          }}
          roles={roles}
          branches={assignableBranches(ctx)}
        />
      ) : (
        <p className="text-sm">This person has access you can&apos;t change. Ask someone with a wider role.</p>
      )}
    </div>
  );
}

export default function StaffMemberPage({ params }: PageProps<"/settings/staff/[userId]">) {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
      <EditStaff params={params} />
    </Suspense>
  );
}
