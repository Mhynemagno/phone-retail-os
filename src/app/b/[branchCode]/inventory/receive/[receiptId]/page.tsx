import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getReceipt, getReceivableCatalog } from "@/domains/inventory/receiving/queries";
import { ReceiptEditor } from "@/domains/inventory/receiving/receipt-editor";
import { requireBranchPermission } from "@/domains/org/session";
import { formatDateTime } from "@/lib/format";

async function ReceiptView({ params }: { params: Promise<{ branchCode: string; receiptId: string }> }) {
  const { branchCode, receiptId } = await params;
  const { ctx, branch } = await requireBranchPermission(branchCode, "inventory.receive");
  const [receipt, catalog] = await Promise.all([getReceipt(receiptId), getReceivableCatalog()]);
  if (!receipt || receipt.branchId !== branch.id) notFound();

  return (
    <>
      <p className="text-sm text-muted-foreground">
        Started {formatDateTime(receipt.createdAt)}
        {receipt.supplierName && ` · ${receipt.supplierName}`}
        {receipt.reference && ` · ${receipt.reference}`}
      </p>
      {receipt.status === "DRAFT" ? (
        <ReceiptEditor receipt={receipt} catalog={catalog} branchCode={branch.code} canAddProducts={ctx.permissions.includes("catalog.manage")} />
      ) : (
        <>
          <p className="font-medium">{receipt.status === "COMMITTED" ? "This delivery has been received." : "This session was discarded."}</p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>IMEI / serial</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Unit cost (AED)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {receipt.lines.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>
                    {l.label} <span className="font-mono text-xs text-muted-foreground">{l.sku}</span>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{l.identifiers.map((i) => i.value).join(", ") || "—"}</TableCell>
                  <TableCell aria-label="Quantity" className="text-right tabular-nums">{l.quantity}</TableCell>
                  <TableCell className="text-right tabular-nums">{l.unitCost ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </>
  );
}

export default function ReceiptPage({ params }: PageProps<"/b/[branchCode]/inventory/receive/[receiptId]">) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Receiving session</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <ReceiptView params={params} />
      </Suspense>
    </div>
  );
}
