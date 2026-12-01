import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { SignOutButton } from "@/components/sign-out-button";
import { navFor } from "@/domains/org/nav";
import { getBranchByCode, getSessionContext, redirectIfLapsed } from "@/domains/org/session";
import { TrialBanner } from "@/domains/org/trial-banner";
import { isPlatformAdmin } from "@/domains/platform/queries";

async function BranchFrame({ params, children }: { params: Promise<{ branchCode: string }>; children: ReactNode }) {
  const { branchCode } = await params;
  const ctx = await getSessionContext();
  if (!ctx) redirect("/login");
  redirectIfLapsed(ctx);
  const branch = await getBranchByCode(decodeURIComponent(branchCode));
  if (!branch) notFound();

  const base = `/b/${encodeURIComponent(branch.code)}`;
  const items = navFor(ctx.permissions);
  const platformAdmin = await isPlatformAdmin();

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm text-muted-foreground">{ctx.company?.name}</p>
          <p className="truncate font-semibold">
            {branch.name} <span className="text-sm font-normal text-muted-foreground">· {ctx.role?.name}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          {platformAdmin && (
            <Link href="/platform" className="text-sm underline underline-offset-4">
              Platform admin
            </Link>
          )}
          {ctx.branches.length > 1 && (
            <Link href="/select-branch" className="text-sm underline underline-offset-4">
              Switch branch
            </Link>
          )}
          <SignOutButton />
        </div>
      </header>
      <TrialBanner ctx={ctx} />
      <nav aria-label="Main" className="flex gap-1 overflow-x-auto border-b px-2 py-1">
        {items.map((item) => (
          <Link
            key={item.href}
            href={/^\/(settings|central)\b/.test(item.href) ? item.href : `${base}${item.href}`}
            className="rounded-md px-3 py-1.5 text-sm whitespace-nowrap hover:bg-muted"
          >
            {item.label}
          </Link>
        ))}
      </nav>
      <main className="flex-1 p-4">{children}</main>
    </>
  );
}

export default function BranchLayout({ children, params }: LayoutProps<"/b/[branchCode]">) {
  return (
    <div className="flex flex-1 flex-col">
      <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Loading…</p>}>
        <BranchFrame params={params}>{children}</BranchFrame>
      </Suspense>
    </div>
  );
}
