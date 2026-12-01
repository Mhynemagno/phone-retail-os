import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { SignOutButton } from "@/components/sign-out-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getSessionContext } from "@/domains/org/session";
import { formatAed } from "@/domains/sales/money";
import { formatDateTime } from "@/lib/format";

const limit = (used: number | null, max: number | null) => (max === null ? `${used} (unlimited)` : `${used} of ${max}`);

async function Billing() {
  const ctx = await getSessionContext();
  if (!ctx) redirect("/login");
  const s = ctx.subscription;
  if (!s || (!s.isOwner && s.status !== "lapsed")) notFound(); // billing is the owner's business while active

  if (!s.isOwner) {
    return (
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>{s.organizationName}&apos;s subscription has ended</CardTitle>
          <CardDescription>Ask your company owner to renew it. Your account and data are kept.</CardDescription>
        </CardHeader>
        <CardContent>
          <SignOutButton />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>{s.status === "lapsed" ? "Your subscription has ended" : "Plan & billing"}</CardTitle>
        <CardDescription>{s.organizationName}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
          <dt className="text-muted-foreground">Plan</dt>
          <dd>
            {s.planName ?? "None"}
            {s.monthlyPrice !== null && ` · ${formatAed(s.monthlyPrice)}/month + VAT`}
          </dd>
          <dt className="text-muted-foreground">Status</dt>
          <dd>
            {s.status === "lapsed" ? "Ended" : s.status === "trial" ? "Free trial" : "Paid"}
            {s.status === "trial" && s.trialEndsAt && ` until ${formatDateTime(s.trialEndsAt)}`}
            {s.status === "active" && s.paidUntil && ` until ${s.paidUntil}`}
          </dd>
          <dt className="text-muted-foreground">Branches</dt>
          <dd>{limit(s.branchesUsed, s.maxBranches)}</dd>
          <dt className="text-muted-foreground">Staff</dt>
          <dd>{limit(s.staffUsed, s.maxStaff)}</dd>
        </dl>
        <p>
          {s.status === "lapsed"
            ? "Your staff can't sign in until it's renewed. Nothing has been deleted."
            : "To renew, upgrade or change your plan,"}{" "}
          contact your Mobile Retail OS account manager. We&apos;ll send an invoice; access continues as soon as it&apos;s paid.
        </p>
        <div className="flex items-center gap-3">
          {s.status !== "lapsed" && (
            <Link href="/select-branch" className="underline underline-offset-4">
              Back to branches
            </Link>
          )}
          <SignOutButton />
        </div>
      </CardContent>
    </Card>
  );
}

export default function BillingPage() {
  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Billing />
      </Suspense>
    </main>
  );
}
