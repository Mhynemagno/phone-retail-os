import { notFound } from "next/navigation";
import { Suspense } from "react";
import { listRoles } from "@/domains/org/admin";
import { getSessionContext } from "@/domains/org/session";
import { assignableBranches, assignableRoles } from "@/domains/org/staff/assignable";
import { StaffForm } from "@/domains/org/staff/staff-form";

async function Invite() {
  const ctx = await getSessionContext();
  if (!ctx?.permissions.includes("staff.manage")) notFound();
  const roles = assignableRoles(ctx, await listRoles());
  return <StaffForm mode="invite" roles={roles} branches={assignableBranches(ctx)} />;
}

export default function InvitePage() {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Invite staff</h1>
        <p className="text-sm text-muted-foreground">They&apos;ll get an email to choose a password.</p>
      </div>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Invite />
      </Suspense>
    </div>
  );
}
