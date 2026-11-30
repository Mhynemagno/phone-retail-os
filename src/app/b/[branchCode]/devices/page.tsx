import { redirect } from "next/navigation";
import { Suspense } from "react";
import { findDeviceByImei } from "@/domains/inventory/device";
import { requireBranchPermission } from "@/domains/org/session";

// Find a phone by IMEI, then show its history.
async function Find({ params, searchParams }: PageProps<"/b/[branchCode]/devices">) {
  const [{ branchCode }, sp] = await Promise.all([params, searchParams]);
  const { branch } = await requireBranchPermission(branchCode, "inventory.view");
  const imei = typeof sp.imei === "string" ? sp.imei.replace(/\D/g, "") : "";
  const id = imei.length === 15 ? await findDeviceByImei(imei) : null;
  if (id) redirect(`/b/${encodeURIComponent(branch.code)}/devices/${id}`);
  return (
    <>
      {sp.imei !== undefined && (
        <p role="alert" className="text-sm">
          {imei.length === 15 ? "No phone with that IMEI in the branches you can see." : "Enter the phone's 15-digit IMEI."}
        </p>
      )}
      <form method="get" role="search" className="flex items-center gap-2 text-sm">
        <label htmlFor="imei">IMEI</label>
        <input id="imei" name="imei" inputMode="numeric" defaultValue={imei} className="h-8 w-48 rounded-md border bg-background px-2" />
      </form>
    </>
  );
}

export default function FindDevicePage(props: PageProps<"/b/[branchCode]/devices">) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Find a phone</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Searching…</p>}>
        <Find {...props} />
      </Suspense>
    </div>
  );
}
