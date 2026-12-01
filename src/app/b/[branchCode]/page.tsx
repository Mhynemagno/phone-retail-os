import { Suspense } from "react";
import { getBranchByCode, getSessionContext } from "@/domains/org/session";
import { KpiGrid } from "@/domains/reporting/kpis";
import { getBranchToday } from "@/domains/reporting/queries";
import { classifyStock, dubaiToday, LOW_STOCK_AT, summarize } from "@/domains/reporting/report";

async function Welcome() {
  const ctx = await getSessionContext();
  return <h1 className="text-xl font-semibold">Welcome{ctx?.fullName ? `, ${ctx.fullName}` : ""}</h1>;
}

// Today's figures for this branch, for people who can see its reports.
async function Today({ params }: { params: Promise<{ branchCode: string }> }) {
  const { branchCode } = await params;
  const [ctx, branch] = await Promise.all([getSessionContext(), getBranchByCode(decodeURIComponent(branchCode))]);
  if (!ctx || !branch || !ctx.permissions.includes("reports.view")) return null;
  const today = dubaiToday();
  const t = await getBranchToday(branch.id, today);
  if (!t) return null;
  const s = summarize(t.daily);
  return (
    <KpiGrid
      label="Today"
      items={[
        { label: "Net sales today", value: s.netSales, kind: "aed" },
        { label: "Sales today", value: s.salesCount, kind: "int" },
        { label: `Low stock (≤ ${LOW_STOCK_AT} available)`, value: classifyStock(t.stock, today).low.length, kind: "int" },
        { label: "Transfers in progress", value: t.pendingTransfers, kind: "int" },
      ]}
    />
  );
}

export default function BranchHome({ params }: PageProps<"/b/[branchCode]">) {
  return (
    <div className="flex flex-col gap-4">
      <Suspense fallback={<h1 className="text-xl font-semibold">Welcome</h1>}>
        <Welcome />
      </Suspense>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading today&apos;s figures…</p>}>
        <Today params={params} />
      </Suspense>
    </div>
  );
}
