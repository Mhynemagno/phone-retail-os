import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listStaff } from "@/domains/org/admin";
import { getSessionContext } from "@/domains/org/session";

async function StaffList() {
  const ctx = await getSessionContext();
  if (!ctx?.permissions.includes("staff.manage")) notFound();
  const staff = await listStaff();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Email</TableHead>
          <TableHead>Role</TableHead>
          <TableHead>Branches</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {staff.map((s) => (
          <TableRow key={s.id}>
            <TableCell>
              {s.id === ctx.userId ? (
                <span className="font-medium">{s.fullName} (you)</span>
              ) : (
                <Link href={`/settings/staff/${s.id}`} className="font-medium underline-offset-4 hover:underline">
                  {s.fullName || s.email}
                </Link>
              )}
            </TableCell>
            <TableCell>{s.email}</TableCell>
            <TableCell>{s.roleName ?? <span className="text-muted-foreground">Not assigned</span>}</TableCell>
            <TableCell>{s.branches.map((b) => b.name).join(", ") || "—"}</TableCell>
            <TableCell>{s.isActive ? <Badge variant="outline">Active</Badge> : <Badge variant="secondary">Inactive</Badge>}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default function StaffPage() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Staff</h1>
        <Link href="/settings/staff/invite" className="rounded-lg bg-primary px-3 py-1.5 text-sm text-primary-foreground">
          Invite staff
        </Link>
      </div>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading staff…</p>}>
        <StaffList />
      </Suspense>
    </div>
  );
}
