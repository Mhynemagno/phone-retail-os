import { Suspense } from "react";
import { AdjustForm } from "@/domains/inventory/adjust-form";
import { getBranchStock } from "@/domains/inventory/queries";
import { getReceivableCatalog } from "@/domains/inventory/receiving/queries";
import { requireBranchPermission } from "@/domains/org/session";

async function Adjust({ params }: { params: Promise<{ branchCode: string }> }) {
  const { branchCode } = await params;
  const { branch } = await requireBranchPermission(branchCode, "inventory.adjust");
  const [catalog, stock] = await Promise.all([getReceivableCatalog(), getBranchStock(branch.id)]);
  const onHand = new Map(stock.map((s) => [s.variantId, s.onHand]));
  const options = catalog
    .filter((v) => v.tracking === "QUANTITY")
    .map((v) => ({ id: v.id, sku: v.sku, label: v.label, onHand: onHand.get(v.id) ?? 0 }));
  return <AdjustForm branchId={branch.id} options={options} />;
}

export default function AdjustPage({ params }: PageProps<"/b/[branchCode]/inventory/adjust">) {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Adjust stock</h1>
        <p className="text-sm text-muted-foreground">
          Correct quantity-tracked stock after a count or damage. Every change is recorded with your reason.
        </p>
      </div>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Adjust params={params} />
      </Suspense>
    </div>
  );
}
