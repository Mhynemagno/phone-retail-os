import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getBranchByCode, getSessionContext } from "@/domains/org/session";
import { listTransfers, STATUS_LABEL } from "@/domains/transfers/queries";
import { formatDateTime } from "@/lib/format";

async function Transfers({ params }: { params: Promise<{ branchCode: string }> }) {
  const { branchCode } = await params;
  const [ctx, branch] = await Promise.all([getSessionContext(), getBranchByCode(decodeURIComponent(branchCode))]);
  if (!ctx || !branch || !ctx.permissions.includes("inventory.view")) notFound();
  const rows = await listTransfers(branch.id);
  const base = `/b/${encodeURIComponent(branch.code)}/transfers`;
  return (
    <>
      {ctx.permissions.includes("transfers.request") && (
        <div>
          <Link href={`${base}/new`} className="rounded-lg bg-primary px-3 py-1.5 text-sm text-primary-foreground">
            New transfer
          </Link>
        </div>
      )}
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No transfers yet.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Transfer</TableHead>
              <TableHead>Direction</TableHead>
              <TableHead className="text-right">Units</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Requested</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((t) => (
              <TableRow key={t.id}>
                <TableCell>
                  <Link href={`${base}/${t.id}`} className="font-mono underline-offset-4 hover:underline">
                    T-{String(t.number).padStart(6, "0")}
                  </Link>
                </TableCell>
                <TableCell>{t.direction === "out" ? `To ${t.otherBranch}` : `From ${t.otherBranch}`}</TableCell>
                <TableCell className="text-right tabular-nums">{t.units}</TableCell>
                <TableCell>
                  <Badge variant="outline">{STATUS_LABEL[t.status]}</Badge>
                </TableCell>
                <TableCell className="whitespace-nowrap">{formatDateTime(t.requestedAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}

export default function TransfersPage({ params }: PageProps<"/b/[branchCode]/transfers">) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Transfers</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Transfers params={params} />
      </Suspense>
    </div>
  );
}
