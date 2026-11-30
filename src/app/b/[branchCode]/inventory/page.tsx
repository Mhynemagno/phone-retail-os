import Link from "next/link";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getBranchStock } from "@/domains/inventory/queries";
import { requireBranchPermission } from "@/domains/org/session";

async function Stock({ params }: { params: Promise<{ branchCode: string }> }) {
  const { branchCode } = await params;
  const { ctx, branch } = await requireBranchPermission(branchCode, "inventory.view");
  const rows = await getBranchStock(branch.id);
  const base = `/b/${encodeURIComponent(branch.code)}/inventory`;

  return (
    <>
      <form method="get" action={`/b/${encodeURIComponent(branch.code)}/devices`} role="search" className="flex items-center gap-2 text-sm">
        <label htmlFor="find-imei">Find a phone</label>
        <input id="find-imei" name="imei" inputMode="numeric" placeholder="IMEI" className="h-8 w-48 rounded-md border bg-background px-2" />
      </form>
      <div className="flex flex-wrap gap-3 text-sm">
        <Link href={`${base}/movements`} className="underline underline-offset-4">
          Movement history
        </Link>
        {ctx.permissions.includes("inventory.receive") && (
          <Link href={`${base}/receive`} className="underline underline-offset-4">
            Receive stock
          </Link>
        )}
        {ctx.permissions.includes("inventory.adjust") && (
          <>
            <Link href={`${base}/adjust`} className="underline underline-offset-4">
              Adjust stock
            </Link>
            <Link href={`${base}/quarantine`} className="underline underline-offset-4">
              Quarantine
            </Link>
          </>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No stock in this branch yet.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead>SKU</TableHead>
              <TableHead>Tracking</TableHead>
              <TableHead className="text-right">On hand</TableHead>
              <TableHead className="text-right">Reserved</TableHead>
              <TableHead className="text-right">Quarantined</TableHead>
              <TableHead className="text-right">Available</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.variantId}>
                <TableCell>
                  <span className="font-medium">
                    {r.brand} {r.model}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {[r.ramGb && `${r.ramGb} GB RAM`, r.storageGb && `${r.storageGb} GB`, r.color].filter(Boolean).join(" · ")}
                  </span>
                </TableCell>
                <TableCell className="font-mono text-xs">{r.sku}</TableCell>
                <TableCell>
                  <Badge variant="outline">{r.tracking === "SERIALIZED" ? "Per device" : "Quantity"}</Badge>
                </TableCell>
                <TableCell aria-label="On hand" className="text-right tabular-nums">{r.onHand}</TableCell>
                <TableCell className="text-right tabular-nums">{r.reserved}</TableCell>
                <TableCell aria-label="Quarantined" className="text-right tabular-nums">{r.quarantined}</TableCell>
                <TableCell aria-label="Available" className="text-right font-medium tabular-nums">{r.available}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}

export default function InventoryPage({ params }: PageProps<"/b/[branchCode]/inventory">) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Stock</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading stock…</p>}>
        <Stock params={params} />
      </Suspense>
    </div>
  );
}
