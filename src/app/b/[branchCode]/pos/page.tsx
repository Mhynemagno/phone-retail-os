import { Suspense } from "react";
import { requireBranchPermission } from "@/domains/org/session";
import { Pos } from "@/domains/sales/pos";
import { getPosCatalog } from "@/domains/sales/queries";

async function PosLoader({ params }: { params: Promise<{ branchCode: string }> }) {
  const { branchCode } = await params;
  const { ctx, branch } = await requireBranchPermission(branchCode, "sales.create");
  const catalog = await getPosCatalog(branch.id);
  return (
    <Pos
      branchId={branch.id}
      branchCode={branch.code}
      variants={catalog.variants}
      methods={catalog.methods}
      vatRate={catalog.vatRate}
      canDiscount={ctx.permissions.includes("sales.discount")}
      maxDiscountPct={ctx.role?.maxDiscountPct ?? 0}
    />
  );
}

export default function PosPage({ params }: PageProps<"/b/[branchCode]/pos">) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Point of sale</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <PosLoader params={params} />
      </Suspense>
    </div>
  );
}
