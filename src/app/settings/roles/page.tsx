import { Lock } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listRoles } from "@/domains/org/admin";
import { getSessionContext } from "@/domains/org/session";

const SCOPE = { SINGLE: "One branch", MULTIPLE: "Several branches", ALL: "All branches" } as const;

async function RolesList() {
  const ctx = await getSessionContext();
  if (!ctx?.permissions.includes("roles.manage")) notFound();
  const roles = await listRoles();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Role</TableHead>
          <TableHead>Branch access</TableHead>
          <TableHead>Permissions</TableHead>
          <TableHead>Max discount</TableHead>
          <TableHead>Staff</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {roles.map((r) => (
          <TableRow key={r.id}>
            <TableCell>
              <Link href={`/settings/roles/${r.id}`} className="inline-flex items-center gap-1.5 font-medium underline-offset-4 hover:underline">
                {r.name}
                {r.isOwnerRole && <Lock aria-label="Locked" className="size-3.5" />}
              </Link>
            </TableCell>
            <TableCell>{SCOPE[r.scope]}</TableCell>
            <TableCell>{r.permissions.length}</TableCell>
            <TableCell>{r.maxDiscountPct}%</TableCell>
            <TableCell>{r.staffCount}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default function RolesPage() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Roles</h1>
        <Link href="/settings/roles/new" className="rounded-lg bg-primary px-3 py-1.5 text-sm text-primary-foreground">
          New role
        </Link>
      </div>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading roles…</p>}>
        <RolesList />
      </Suspense>
    </div>
  );
}
