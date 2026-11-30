import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { SignOutButton } from "@/components/sign-out-button";
import { getSessionContext, redirectIfLapsed } from "@/domains/org/session";

async function CentralFrame({ children }: { children: ReactNode }) {
  const ctx = await getSessionContext();
  if (!ctx) redirect("/login");
  redirectIfLapsed(ctx);
  if (!ctx.permissions.includes("reports.view")) notFound();
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm text-muted-foreground">{ctx.company?.name}</p>
          <p className="font-semibold">Business Central</p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/select-branch" className="text-sm underline underline-offset-4">
            Back to branches
          </Link>
          <SignOutButton />
        </div>
      </header>
      <main className="flex-1 p-4">{children}</main>
    </>
  );
}

export default function CentralLayout({ children }: LayoutProps<"/central">) {
  return (
    <div className="flex flex-1 flex-col">
      <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Loading…</p>}>
        <CentralFrame>{children}</CentralFrame>
      </Suspense>
    </div>
  );
}
