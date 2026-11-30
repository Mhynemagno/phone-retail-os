import { Suspense } from "react";
import { getSessionContext } from "@/domains/org/session";

async function Welcome() {
  const ctx = await getSessionContext();
  return <h1 className="text-xl font-semibold">Welcome{ctx?.fullName ? `, ${ctx.fullName}` : ""}</h1>;
}

export default function BranchHome() {
  return (
    <div className="flex flex-col gap-1">
      <Suspense fallback={<h1 className="text-xl font-semibold">Welcome</h1>}>
        <Welcome />
      </Suspense>
      <p className="text-sm text-muted-foreground">Inventory, sales and transfers will appear here as they are built.</p>
    </div>
  );
}
