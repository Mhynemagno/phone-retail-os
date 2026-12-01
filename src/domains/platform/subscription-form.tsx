"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { setSubscriptionAction } from "./actions";

type Props = {
  orgId: string;
  name: string;
  plan: string | null;
  paidUntil: string | null;
  trialEndsOn: string | null;
  plans: { code: string; name: string }[];
};

export function SubscriptionForm({ orgId, name, plan, paidUntil, trialEndsOn, plans }: Props) {
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(form: FormData) {
    setBusy(true);
    setMessage(null);
    try {
      const res = await setSubscriptionAction({
        orgId,
        plan: String(form.get("plan")),
        paidUntil: String(form.get("paidUntil") ?? ""),
        trialEndsOn: String(form.get("trialEndsOn") ?? ""),
      });
      setMessage(res.ok ? { ok: true, text: "Saved." } : { ok: false, text: res.error });
    } catch {
      setMessage({ ok: false, text: "Connection problem. Please try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form action={onSubmit} aria-label={`Subscription for ${name}`} className="flex flex-wrap items-end gap-2 text-sm">
      <label className="flex flex-col gap-1">
        Plan
        <select name="plan" defaultValue={plan ?? "STARTER"} className="h-8 rounded-md border bg-background px-2">
          {plans.map((p) => (
            <option key={p.code} value={p.code}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        Paid until
        <input type="date" name="paidUntil" defaultValue={paidUntil ?? ""} className="h-8 rounded-md border bg-background px-2" />
      </label>
      <label className="flex flex-col gap-1">
        Trial ends
        <input type="date" name="trialEndsOn" defaultValue={trialEndsOn ?? ""} className="h-8 rounded-md border bg-background px-2" />
      </label>
      <Button type="submit" size="sm" disabled={busy}>
        Save
      </Button>
      {message && (
        <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"}>
          {message.text}
        </p>
      )}
    </form>
  );
}
