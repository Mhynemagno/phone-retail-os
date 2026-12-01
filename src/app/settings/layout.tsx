import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { SignOutButton } from "@/components/sign-out-button";
import { getSessionContext, redirectIfLapsed } from "@/domains/org/session";

async function SettingsFrame({ children }: { children: ReactNode }) {
  const ctx = await getSessionContext();
  if (!ctx) redirect("/login");
  redirectIfLapsed(ctx);
  const canStaff = ctx.permissions.includes("staff.manage");
  const canRoles = ctx.permissions.includes("roles.manage");
  const canImport = ctx.permissions.includes("inventory.adjust");
  const canBranches = ctx.permissions.includes("branches.manage");
  const isOwner = !!ctx.subscription?.isOwner;
  const canCompany = ctx.permissions.includes("settings.manage");
  const canAudit = ctx.permissions.includes("audit.view") && ctx.role?.scope === "ALL";
  if (!canStaff && !canRoles && !canImport && !canBranches && !canCompany && !canAudit) notFound();

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-sm text-muted-foreground">{ctx.company?.name}</p>
          <p className="font-semibold">Settings</p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/select-branch" className="text-sm underline underline-offset-4">
            Back to branches
          </Link>
          <SignOutButton />
        </div>
      </header>
      <nav aria-label="Settings" className="flex gap-1 border-b px-2 py-1">
        {canStaff && (
          <Link href="/settings/staff" className="rounded-md px-3 py-1.5 text-sm hover:bg-muted">
            Staff
          </Link>
        )}
        {canRoles && (
          <Link href="/settings/roles" className="rounded-md px-3 py-1.5 text-sm hover:bg-muted">
            Roles
          </Link>
        )}
        {canCompany && (
          <Link href="/settings/company" className="rounded-md px-3 py-1.5 text-sm hover:bg-muted">
            Company
          </Link>
        )}
        {canBranches && (
          <Link href="/settings/branches" className="rounded-md px-3 py-1.5 text-sm hover:bg-muted">
            Branches
          </Link>
        )}
        {isOwner && (
          <Link href="/billing" className="rounded-md px-3 py-1.5 text-sm hover:bg-muted">
            Plan &amp; billing
          </Link>
        )}
        {canAudit && (
          <Link href="/settings/audit" className="rounded-md px-3 py-1.5 text-sm hover:bg-muted">
            Audit log
          </Link>
        )}
        {canImport && (
          <Link href="/settings/import" className="rounded-md px-3 py-1.5 text-sm hover:bg-muted">
            Import stock
          </Link>
        )}
      </nav>
      <main className="flex-1 p-4">{children}</main>
    </>
  );
}

export default function SettingsLayout({ children }: LayoutProps<"/settings">) {
  return (
    <div className="flex flex-1 flex-col">
      <Suspense fallback={<p className="p-4 text-sm text-muted-foreground">Loading…</p>}>
        <SettingsFrame>{children}</SettingsFrame>
      </Suspense>
    </div>
  );
}
