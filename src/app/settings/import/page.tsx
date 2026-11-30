import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ImportWizard } from "@/domains/import/import-wizard";
import { getSessionContext } from "@/domains/org/session";

async function Gate() {
  const ctx = await getSessionContext();
  if (!ctx?.permissions.includes("inventory.adjust")) notFound();
  return <ImportWizard />;
}

export default function ImportPage() {
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Import opening stock</h1>
        <p className="text-sm text-muted-foreground">
          Bring in your existing stock list. One row per phone (with its IMEI) or per counted product (with a quantity). We check every
          row first; nothing is added until the whole file is clean.
        </p>
      </div>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Gate />
      </Suspense>
    </div>
  );
}
