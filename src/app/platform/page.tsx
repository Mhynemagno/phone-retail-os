import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { SignOutButton } from "@/components/sign-out-button";
import { Badge } from "@/components/ui/badge";
import { getSessionContext } from "@/domains/org/session";
import { platformCompanies } from "@/domains/platform/queries";
import { SubscriptionForm } from "@/domains/platform/subscription-form";
import { dubaiToday } from "@/domains/reporting/report";

const STATUS: Record<string, string> = { active: "Paid", trial: "Trial", lapsed: "Lapsed" };

async function Companies() {
  if (!(await getSessionContext())) redirect("/login");
  const data = await platformCompanies();
  if (!data) notFound();
  return (
    <ul aria-label="Companies" className="flex flex-col gap-3">
      {data.companies.map((c) => (
        <li key={c.id} className="flex flex-col gap-2 rounded-lg border p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{c.name}</span>
            <Badge variant={c.status === "lapsed" ? "destructive" : "outline"}>{STATUS[c.status] ?? c.status}</Badge>
            <span className="text-sm text-muted-foreground">
              {c.branches_used} branch(es) · {c.staff_used} staff · {c.owner_email ?? "no owner"}
            </span>
          </div>
          <SubscriptionForm
            orgId={c.id}
            name={c.name}
            plan={c.plan_code}
            paidUntil={c.paid_until}
            trialEndsOn={c.trial_ends_at ? dubaiToday(new Date(c.trial_ends_at)) : null}
            plans={data.plans}
          />
        </li>
      ))}
    </ul>
  );
}

export default function PlatformPage() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 p-6">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">Platform admin</h1>
          <p className="text-sm text-muted-foreground">
            Record payments by setting each company&apos;s plan and paid-until date. Paid-until runs through the end of that day (Dubai time).
          </p>
        </div>
        <SignOutButton />
      </div>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Companies />
      </Suspense>
    </main>
  );
}
