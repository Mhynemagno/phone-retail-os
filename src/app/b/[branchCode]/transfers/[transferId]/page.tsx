import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getBranchByCode, getSessionContext } from "@/domains/org/session";
import { getTransfer, STATUS_LABEL } from "@/domains/transfers/queries";
import { TransferActions } from "@/domains/transfers/transfer-actions";
import { formatDateTime } from "@/lib/format";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Transfer({ params }: { params: Promise<{ branchCode: string; transferId: string }> }) {
  const { branchCode, transferId } = await params;
  const [ctx, branch] = await Promise.all([getSessionContext(), getBranchByCode(decodeURIComponent(branchCode))]);
  if (!ctx || !branch || !UUID.test(transferId)) notFound();
  const t = await getTransfer(transferId);
  if (!t || (t.from_branch_id !== branch.id && t.to_branch_id !== branch.id)) notFound();
  const has = (p: string) => ctx.permissions.includes(p as never);
  const isSource = t.from_branch_id === branch.id;
  const isDest = t.to_branch_id === branch.id;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="font-mono text-sm text-muted-foreground">T-{String(t.number).padStart(6, "0")}</p>
          <p className="font-medium">
            {t.fromName} → {t.toName}
          </p>
          <p className="text-xs text-muted-foreground">Requested {formatDateTime(t.requested_at)}</p>
        </div>
        <p role="status" aria-label="Transfer status" className="rounded-md border px-2 py-1 text-sm font-medium">
          {STATUS_LABEL[t.status]}
        </p>
      </div>
      {t.note && <p className="text-sm">Note: {t.note}</p>}
      {t.cancel_reason && <p className="text-sm">Cancelled: {t.cancel_reason}</p>}
      {t.close_reason && (
        <p className="text-sm">
          Closed ({t.returned_to_source ? "remainder returned to sender" : "remainder written off"}): {t.close_reason}
        </p>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Product</TableHead>
            <TableHead className="text-right">Requested</TableHead>
            <TableHead className="text-right">Sent</TableHead>
            <TableHead className="text-right">Received</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {t.items.map((i) => (
            <TableRow key={i.id}>
              <TableCell>
                {i.label} <span className="font-mono text-xs text-muted-foreground">{i.sku}</span>
              </TableCell>
              <TableCell className="text-right tabular-nums">{i.requested}</TableCell>
              <TableCell className="text-right tabular-nums">{i.dispatched}</TableCell>
              <TableCell className="text-right tabular-nums">{i.received}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <TransferActions
        transferId={t.id}
        status={t.status}
        items={t.items}
        can={{
          approve: isSource && has("transfers.approve"),
          dispatch: isSource && has("transfers.dispatch"),
          receive: isDest && has("transfers.receive"),
          close: isSource && has("transfers.approve"),
          cancel: has("transfers.request") || (isSource && has("transfers.approve")),
        }}
      />
    </>
  );
}

export default function TransferPage({ params }: PageProps<"/b/[branchCode]/transfers/[transferId]">) {
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <h1 className="text-xl font-semibold">Transfer</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Transfer params={params} />
      </Suspense>
    </div>
  );
}
