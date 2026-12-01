import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CompanyForm, PaymentMethodForm } from "@/domains/org/company-forms";
import { getSessionContext } from "@/domains/org/session";
import { createClient } from "@/lib/supabase/server";

async function Company() {
  const ctx = await getSessionContext();
  if (!ctx?.permissions.includes("settings.manage")) notFound();
  const supabase = await createClient();
  const [org, methods] = await Promise.all([
    supabase.from("organizations").select("name, vat_rate").single(),
    supabase.from("payment_methods").select("id, code, name, fee_pct, is_active").order("name"),
  ]);
  if (!org.data) notFound();
  return (
    <>
      <section aria-labelledby="company-h" className="flex flex-col gap-2">
        <h2 id="company-h" className="font-medium">
          Company and VAT
        </h2>
        <p className="text-sm text-muted-foreground">Prices are VAT-inclusive. A new rate applies to new sales only; past receipts keep theirs.</p>
        <CompanyForm name={org.data.name} vatPct={Math.round(Number(org.data.vat_rate) * 10000) / 100} />
      </section>
      <section aria-labelledby="methods-h" className="flex flex-col gap-2">
        <h2 id="methods-h" className="font-medium">
          Payment methods
        </h2>
        <p className="text-sm text-muted-foreground">
          The fee is what the provider charges you (shown in financial reports). A new fee applies to new payments only.
        </p>
        <ul className="flex flex-col gap-2">
          {(methods.data ?? []).map((m) => (
            <li key={m.id} className="rounded-lg border p-3">
              <PaymentMethodForm method={{ id: m.id, code: m.code, name: m.name, feePct: Number(m.fee_pct), isActive: m.is_active }} />
            </li>
          ))}
        </ul>
        <div className="rounded-lg border border-dashed p-3">
          <PaymentMethodForm method={null} />
        </div>
      </section>
    </>
  );
}

export default function CompanyPage() {
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-xl font-semibold">Company settings</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Company />
      </Suspense>
    </div>
  );
}
