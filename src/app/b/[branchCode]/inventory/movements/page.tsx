import { Suspense } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getMovements } from "@/domains/inventory/queries";
import { requireBranchPermission } from "@/domains/org/session";
import { formatDateTime } from "@/lib/format";

const LABELS: Record<string, string> = {
  OPENING: "Opening",
  RECEIPT: "Received",
  SALE: "Sale",
  RETURN: "Return",
  VOID: "Void",
  TRANSFER_OUT: "Transfer out",
  TRANSFER_IN: "Transfer in",
  ADJUSTMENT: "Adjustment",
};

async function Movements({ params }: { params: Promise<{ branchCode: string }> }) {
  const { branchCode } = await params;
  const { branch } = await requireBranchPermission(branchCode, "inventory.view");
  const rows = await getMovements(branch.id);
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">No stock movements yet.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>When</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>SKU</TableHead>
          <TableHead className="text-right">Change</TableHead>
          <TableHead>Reason</TableHead>
          <TableHead>By</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((m) => (
          <TableRow key={m.id}>
            <TableCell className="whitespace-nowrap">{formatDateTime(m.at)}</TableCell>
            <TableCell>{LABELS[m.type] ?? m.type}</TableCell>
            <TableCell className="font-mono text-xs">{m.sku}</TableCell>
            <TableCell className={`text-right tabular-nums ${m.qtyDelta < 0 ? "text-destructive" : ""}`}>
              {m.qtyDelta > 0 ? `+${m.qtyDelta}` : m.qtyDelta}
            </TableCell>
            <TableCell>{m.reason ?? "—"}</TableCell>
            <TableCell>{m.actor ?? "—"}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default function MovementsPage({ params }: PageProps<"/b/[branchCode]/inventory/movements">) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Movement history</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Movements params={params} />
      </Suspense>
    </div>
  );
}
