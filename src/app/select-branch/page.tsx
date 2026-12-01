import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SignOutButton } from "@/components/sign-out-button";
import { getSessionContext, redirectIfLapsed } from "@/domains/org/session";
import { isPlatformAdmin } from "@/domains/platform/queries";

async function BranchPicker() {
  const ctx = await getSessionContext();
  if (!ctx) redirect("/login");
  redirectIfLapsed(ctx);
  const platformAdmin = await isPlatformAdmin();
  if (platformAdmin && ctx.branches.length === 0) redirect("/platform");
  if (ctx.branches.length === 1) redirect(`/b/${encodeURIComponent(ctx.branches[0].code)}`);

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">{ctx.company?.name ?? "Mobile Retail OS"}</h1>
          <p className="text-sm text-muted-foreground">{ctx.fullName || ctx.email}</p>
        </div>
        <SignOutButton />
      </div>

      {ctx.branches.length === 0 ? (
        <div className="rounded-lg border p-4">
          <p className="font-medium">You haven&apos;t been assigned to a branch yet.</p>
          <p className="text-sm text-muted-foreground">Ask your manager to assign you.</p>
        </div>
      ) : (
        <>
          {platformAdmin && (
            <Link href="/platform" className="rounded-lg border p-3 font-medium hover:bg-muted">
              Platform admin
            </Link>
          )}
          {ctx.permissions.includes("reports.view") && (
            <Link href="/central" className="rounded-lg border p-3 font-medium hover:bg-muted">
              Business Central <span className="block text-sm font-normal text-muted-foreground">Reports across your branches</span>
            </Link>
          )}
          <h2 className="text-sm font-medium text-muted-foreground">Choose a branch</h2>
          <ul aria-label="Branches" className="flex flex-col gap-2">
            {ctx.branches.map((b) => (
              <li key={b.id}>
                <Link
                  href={`/b/${encodeURIComponent(b.code)}`}
                  className="flex items-center justify-between rounded-lg border p-3 hover:bg-muted"
                >
                  <span className="font-medium">{b.name}</span>
                  <span className="text-sm text-muted-foreground">{b.code}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

export default function SelectBranchPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-6">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading your branches…</p>}>
        <BranchPicker />
      </Suspense>
    </main>
  );
}
