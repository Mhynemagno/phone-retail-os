import Link from "next/link";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { startReceiptAction } from "@/domains/inventory/receiving/actions";
import { getReceipts } from "@/domains/inventory/receiving/queries";
import { requireBranchPermission } from "@/domains/org/session";
import { formatDateTime } from "@/lib/format";

const STATUS = { DRAFT: "In progress", COMMITTED: "Received", CANCELLED: "Discarded" } as const;

async function Receiving({ params }: { params: Promise<{ branchCode: string }> }) {
  const { branchCode } = await params;
  const { branch } = await requireBranchPermission(branchCode, "inventory.receive");
  const receipts = await getReceipts(branch.id);
  const base = `/b/${encodeURIComponent(branch.code)}/inventory/receive`;

  return (
    <>
      <form action={startReceiptAction.bind(null, branch.id, branch.code)} className="flex max-w-xl flex-wrap items-end gap-3 rounded-lg border p-4">
        <div className="flex min-w-48 flex-1 flex-col gap-1.5">
          <Label htmlFor="supplier">Supplier</Label>
          <Input id="supplier" name="supplier" maxLength={120} placeholder="Optional" />
        </div>
        <div className="flex min-w-48 flex-1 flex-col gap-1.5">
          <Label htmlFor="reference">Invoice / reference</Label>
          <Input id="reference" name="reference" maxLength={120} placeholder="Optional" />
        </div>
        <Button type="submit">Start receiving</Button>
      </form>

      {receipts.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Started</TableHead>
              <TableHead>Supplier</TableHead>
              <TableHead>Reference</TableHead>
              <TableHead className="text-right">Units</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {receipts.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <Link href={`${base}/${r.id}`} className="underline-offset-4 hover:underline">
                    {formatDateTime(r.createdAt)}
                  </Link>
                </TableCell>
                <TableCell>{r.supplierName ?? "—"}</TableCell>
                <TableCell>{r.reference ?? "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{r.units}</TableCell>
                <TableCell>
                  <Badge variant={r.status === "DRAFT" ? "secondary" : "outline"}>{STATUS[r.status]}</Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}

export default function ReceivingPage({ params }: PageProps<"/b/[branchCode]/inventory/receive">) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Receive stock</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Receiving params={params} />
      </Suspense>
    </div>
  );
}
