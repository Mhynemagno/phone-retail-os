import Link from "next/link";
import type { SessionContext } from "./session";

/** Owners see a reminder in the last 7 days of their trial. */
export function TrialBanner({ ctx }: { ctx: SessionContext }) {
  const s = ctx.subscription;
  const days = s?.trialDaysLeft;
  if (!s?.isOwner || days == null || days > 7) return null;
  return (
    <p role="status" className="border-b bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
      Your free trial ends {days === 0 ? "today" : `in ${days} day${days === 1 ? "" : "s"}`}.{" "}
      <Link href="/billing" className="underline underline-offset-4">
        Plan &amp; billing
      </Link>
    </p>
  );
}
