import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { getBranchByCode, getSessionContext } from "@/domains/org/session";
import { formatAed } from "@/domains/sales/money";
import { PrintButton } from "@/domains/sales/print-button";
import { getSale } from "@/domains/sales/queries";
import { SaleActions } from "@/domains/sales/sale-actions";
import { formatDateTime } from "@/lib/format";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Receipt({ params }: { params: Promise<{ branchCode: string; saleId: string }> }) {
  const { branchCode, saleId } = await params;
  const [ctx, branch] = await Promise.all([getSessionContext(), getBranchByCode(decodeURIComponent(branchCode))]);
  if (!ctx || !branch || !UUID.test(saleId)) notFound();
  const sale = await getSale(saleId);
  if (!sale || sale.branch_id !== branch.id) notFound();
  const n = (v: unknown) => Number(v);
  const canReturn = sale.status === "COMPLETED" && ctx.permissions.includes("sales.return");
  const dubaiDate = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Dubai" });
  // Voids are same-day with no returns (the database enforces this too).
  const canVoid =
    sale.status === "COMPLETED" &&
    ctx.permissions.includes("sales.void") &&
    dubaiDate(new Date(sale.created_at)) === dubaiDate(new Date()) &&
    sale.items.every((i) => i.returned_quantity === 0);

  return (
    <article className="mx-auto flex w-full max-w-xl flex-col gap-4 rounded-lg border p-6 print:border-0">
      <header className="flex items-start justify-between gap-2">
        <div>
          <p className="font-semibold">{ctx.company?.name}</p>
          <p className="text-sm text-muted-foreground">{branch.name}</p>
        </div>
        <div className="text-right text-sm">
          <p className="font-mono">S-{String(sale.number).padStart(6, "0")}</p>
          <p>{formatDateTime(sale.created_at)}</p>
          {sale.status === "VOIDED" && <Badge variant="secondary">Voided</Badge>}
        </div>
      </header>
      {sale.customer_name && <p className="text-sm">Customer: {sale.customer_name}</p>}
      <ul className="flex flex-col gap-2 border-y py-3 text-sm">
        {sale.items.map((i) => (
          <li key={i.id} className="flex justify-between gap-2">
            <span>
              {i.quantity} × {i.label}
              <span className="block font-mono text-xs text-muted-foreground">
                {i.sku}
                {i.identifiers.length > 0 && " · IMEI "}
                {i.identifiers.length > 0 &&
                  (i.device_unit_id ? (
                    <Link href={`/b/${encodeURIComponent(branch.code)}/devices/${i.device_unit_id}`} className="underline-offset-4 hover:underline">
                      {i.identifiers.join(" / ")}
                    </Link>
                  ) : (
                    i.identifiers.join(" / ")
                  ))}
              </span>
              {n(i.discount_amount) > 0 && <span className="block text-xs">Discount {formatAed(n(i.discount_amount))}</span>}
              {i.returned_quantity > 0 && <span className="block text-xs">Returned: {i.returned_quantity}</span>}
            </span>
            <span className="tabular-nums">{formatAed(n(i.gross_amount))}</span>
          </li>
        ))}
      </ul>
      <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm tabular-nums">
        <dt>Subtotal</dt>
        <dd className="text-right">{formatAed(n(sale.subtotal))}</dd>
        <dt>Discount</dt>
        <dd className="text-right">{formatAed(n(sale.discount_total))}</dd>
        <dt>Net (excl. VAT)</dt>
        <dd className="text-right">{formatAed(n(sale.net_total))}</dd>
        <dt>VAT {Math.round(n(sale.vat_rate) * 10000) / 100}%</dt>
        <dd className="text-right">{formatAed(n(sale.vat_total))}</dd>
        <dt className="font-semibold">Total (incl. VAT)</dt>
        <dd className="text-right font-semibold">{formatAed(n(sale.gross_total))}</dd>
      </dl>
      <div className="text-sm">
        <p className="font-medium">Payments</p>
        <ul>
          {sale.payments.map((p) => (
            <li key={p.id} className="flex justify-between gap-2">
              <span>
                {p.kind === "REFUND" ? "Refund · " : ""}
                {p.payment_methods?.name}
                {p.reference && ` · ${p.reference}`} <span className="text-xs text-muted-foreground">(Recorded)</span>
              </span>
              <span className="tabular-nums">{p.kind === "REFUND" ? "−" : ""}{formatAed(n(p.amount))}</span>
            </li>
          ))}
        </ul>
      </div>
      {sale.cashierName && <p className="text-xs text-muted-foreground">Served by {sale.cashierName}</p>}
      {sale.void_reason && <p className="text-sm">Void reason: {sale.void_reason}</p>}
      <div className="print:hidden">
        <PrintButton />
      </div>
      <SaleActions
        saleId={sale.id}
        items={sale.items.map((i) => ({
          id: i.id,
          sku: i.sku,
          label: i.label,
          quantity: i.quantity,
          remaining: i.quantity - i.returned_quantity,
          gross: n(i.gross_amount),
        }))}
        methods={sale.refundMethods}
        canReturn={canReturn}
        canVoid={canVoid}
      />
    </article>
  );
}

export default function ReceiptPage({ params }: PageProps<"/b/[branchCode]/sales/[saleId]">) {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
      <Receipt params={params} />
    </Suspense>
  );
}
