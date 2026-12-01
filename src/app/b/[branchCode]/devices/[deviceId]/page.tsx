import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getDevice } from "@/domains/inventory/device";
import { requireBranchPermission } from "@/domains/org/session";
import { formatAed } from "@/domains/sales/money";
import { formatDateTime } from "@/lib/format";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Device({ params }: PageProps<"/b/[branchCode]/devices/[deviceId]">) {
  const { branchCode, deviceId } = await params;
  const { ctx } = await requireBranchPermission(branchCode, "inventory.view");
  if (!UUID.test(deviceId)) notFound();
  const d = await getDevice(deviceId, ctx.branches);
  if (!d) notFound();
  return (
    <>
      <div>
        <h1 className="text-xl font-semibold">{d.label}</h1>
        <p className="font-mono text-sm text-muted-foreground">
          {d.sku} · IMEI {d.imeis.join(" / ")}
        </p>
      </div>
      <dl className="grid max-w-md grid-cols-2 gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Status</dt>
        <dd>{d.status}</dd>
        <dt className="text-muted-foreground">Branch</dt>
        <dd>{d.branch}</dd>
        {d.cost !== null && (
          <>
            <dt className="text-muted-foreground">Cost</dt>
            <dd>{formatAed(d.cost)}</dd>
          </>
        )}
      </dl>
      <section aria-labelledby="history" className="flex flex-col gap-2">
        <h2 id="history" className="font-medium">
          History
        </h2>
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>What</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead>Note</TableHead>
                <TableHead>Document</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {d.timeline.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="whitespace-nowrap">{formatDateTime(m.at)}</TableCell>
                  <TableCell>{m.what}</TableCell>
                  <TableCell>{m.branch}</TableCell>
                  <TableCell>{m.reason ?? ""}</TableCell>
                  <TableCell>
                    {m.doc && (
                      <Link href={m.doc.href} className="underline underline-offset-4">
                        {m.doc.label}
                      </Link>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <p className="text-xs text-muted-foreground">Only steps at branches you work in are shown.</p>
      </section>
    </>
  );
}

export default function DevicePage(props: PageProps<"/b/[branchCode]/devices/[deviceId]">) {
  return (
    <div className="flex flex-col gap-4">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Device {...props} />
      </Suspense>
    </div>
  );
}
