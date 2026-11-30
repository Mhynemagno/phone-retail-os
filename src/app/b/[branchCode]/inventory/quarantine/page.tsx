import { Suspense } from "react";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getQuarantine } from "@/domains/inventory/queries";
import { QuarantineRow } from "@/domains/inventory/quarantine-row";
import { requireBranchPermission } from "@/domains/org/session";

async function Quarantine({ params }: { params: Promise<{ branchCode: string }> }) {
  const { branchCode } = await params;
  const { branch } = await requireBranchPermission(branchCode, "inventory.adjust");
  const rows = await getQuarantine(branch.id);
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">Nothing is waiting for inspection.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Item</TableHead>
          <TableHead className="text-right">Qty</TableHead>
          <TableHead>Reason</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <QuarantineRow key={r.key} branchId={branch.id} row={r} />
        ))}
      </TableBody>
    </Table>
  );
}

export default function QuarantinePage({ params }: PageProps<"/b/[branchCode]/inventory/quarantine">) {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Returned items to inspect</h1>
        <p className="text-sm text-muted-foreground">
          Returned stock isn&apos;t sold until someone checks it. Put it back to stock, or write it off if it&apos;s damaged.
        </p>
      </div>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Quarantine params={params} />
      </Suspense>
    </div>
  );
}
