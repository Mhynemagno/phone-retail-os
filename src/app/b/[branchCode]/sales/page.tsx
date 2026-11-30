import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getBranchByCode, getSessionContext } from "@/domains/org/session";
import { formatAed } from "@/domains/sales/money";
import { getSales } from "@/domains/sales/queries";
import { formatDateTime } from "@/lib/format";

async function SalesList({ params }: { params: Promise<{ branchCode: string }> }) {
  const { branchCode } = await params;
  const [ctx, branch] = await Promise.all([getSessionContext(), getBranchByCode(decodeURIComponent(branchCode))]);
  if (!ctx || !branch || !(ctx.permissions.includes("sales.create") || ctx.permissions.includes("sales.view_branch"))) notFound();
  const sales = await getSales(branch.id);
  if (sales.length === 0) return <p className="text-sm text-muted-foreground">No sales yet.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Receipt</TableHead>
          <TableHead>Time</TableHead>
          <TableHead>Cashier</TableHead>
          <TableHead className="text-right">Items</TableHead>
          <TableHead className="text-right">Total</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sales.map((s) => (
          <TableRow key={s.id}>
            <TableCell>
              <Link href={`/b/${encodeURIComponent(branch.code)}/sales/${s.id}`} className="font-mono underline-offset-4 hover:underline">
                S-{String(s.number).padStart(6, "0")}
              </Link>
            </TableCell>
            <TableCell className="whitespace-nowrap">{formatDateTime(s.createdAt)}</TableCell>
            <TableCell>{s.cashier}</TableCell>
            <TableCell className="text-right tabular-nums">{s.items}</TableCell>
            <TableCell className="text-right tabular-nums">{formatAed(s.total)}</TableCell>
            <TableCell>
              <Badge variant={s.status === "VOIDED" ? "secondary" : "outline"}>{s.status === "VOIDED" ? "Voided" : "Completed"}</Badge>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default function SalesPage({ params }: PageProps<"/b/[branchCode]/sales">) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Sales</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <SalesList params={params} />
      </Suspense>
    </div>
  );
}
