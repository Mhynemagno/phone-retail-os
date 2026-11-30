import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BranchForm } from "@/domains/org/branch-form";
import { getSessionContext } from "@/domains/org/session";

async function Branches() {
  const ctx = await getSessionContext();
  if (!ctx?.permissions.includes("branches.manage")) notFound();
  const s = ctx.subscription;
  const full = s?.maxBranches != null && s.branchesUsed >= s.maxBranches;
  return (
    <>
      {s && (
        <p className="text-sm text-muted-foreground">
          {s.maxBranches === null ? `${s.branchesUsed} branches` : `${s.branchesUsed} of ${s.maxBranches} branches`} on the {s.planName} plan.
          {full && " To add more, ask us to upgrade your plan."}
        </p>
      )}
      <ul aria-label="Branches" className="flex flex-col gap-2">
        {ctx.branches.map((b) => (
          <li key={b.id} className="flex items-center justify-between rounded-lg border p-3 text-sm">
            <span className="font-medium">{b.name}</span>
            <span className="text-muted-foreground">{b.code}</span>
          </li>
        ))}
      </ul>
      <BranchForm disabled={full} />
    </>
  );
}

export default function BranchesPage() {
  return (
    <div className="flex max-w-xl flex-col gap-4">
      <h1 className="text-xl font-semibold">Branches</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Branches />
      </Suspense>
    </div>
  );
}
