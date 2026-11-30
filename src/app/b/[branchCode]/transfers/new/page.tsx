import { Suspense } from "react";
import { requireBranchPermission } from "@/domains/org/session";
import { getPosCatalog } from "@/domains/sales/queries";
import { NewTransferForm } from "@/domains/transfers/new-transfer-form";
import { companyBranches } from "@/domains/transfers/queries";

async function NewTransfer({ params }: { params: Promise<{ branchCode: string }> }) {
  const { branchCode } = await params;
  const { branch } = await requireBranchPermission(branchCode, "transfers.request");
  const [branches, catalog] = await Promise.all([companyBranches(), getPosCatalog(branch.id)]);
  return (
    <NewTransferForm
      branchCode={branch.code}
      currentBranchId={branch.id}
      branches={branches}
      products={catalog.variants.map((v) => ({ id: v.id, sku: v.sku, label: v.label })).sort((a, b) => a.label.localeCompare(b.label))}
    />
  );
}

export default function NewTransferPage({ params }: PageProps<"/b/[branchCode]/transfers/new">) {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">New transfer</h1>
        <p className="text-sm text-muted-foreground">Ask another branch for stock, or send stock from this branch.</p>
      </div>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <NewTransfer params={params} />
      </Suspense>
    </div>
  );
}
