"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { lookupAction } from "@/domains/inventory/receiving/actions";
import { ScanInput } from "@/domains/inventory/receiving/scan-input";
import { classifyIdentifier, normalizeScan } from "@/domains/lookup/identifiers";
import { createScanGate, type ScanSource } from "@/domains/lookup/scan-gate";
import { completeSaleAction } from "./actions";
import { useCart } from "./cart-store";
import { cartTotals, formatAed, lineTotals, maxDiscount } from "./money";
import type { PaymentMethod, PosVariant } from "./queries";

type Props = {
  branchId: string;
  branchCode: string;
  variants: PosVariant[];
  methods: PaymentMethod[];
  vatRate: number;
  canDiscount: boolean;
  maxDiscountPct: number;
};

export function Pos({ branchId, branchCode, variants, methods, vatRate, canDiscount, maxDiscountPct }: Props) {
  const router = useRouter();
  const cart = useCart();
  const { ensureBranch } = cart;
  useEffect(() => {
    void Promise.resolve(useCart.persist.rehydrate()).then(() => ensureBranch(branchId));
  }, [branchId, ensureBranch]);
  const byId = useMemo(() => new Map(variants.map((v) => [v.id, v])), [variants]);
  const gate = useRef(createScanGate());
  const scanRef = useRef<HTMLInputElement>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [methodId, setMethodId] = useState(methods[0]?.id ?? "");
  const [amountText, setAmountText] = useState<string | null>(null); // null = follow the remaining balance
  const [reference, setReference] = useState("");
  const [customer, setCustomer] = useState("");
  const [busy, setBusy] = useState(false);

  const priced = cart.lines.map((l) => ({ line: l, variant: byId.get(l.variantId) }));
  const totals = cartTotals(
    priced.map(({ line, variant }) => ({ unitPrice: variant?.price ?? 0, quantity: line.quantity, discount: line.discount })),
    vatRate,
  );
  const paid = Math.round(cart.payments.reduce((n, p) => n + p.amount, 0) * 100) / 100;
  const remaining = Math.round((totals.gross - paid) * 100) / 100;
  const amountValue = amountText ?? (remaining > 0 ? remaining.toFixed(2) : "");

  async function onScan(raw: string, source: ScanSource) {
    const code = normalizeScan(raw);
    if (!code || !gate.current.accept(code, source)) return;
    const scanned = classifyIdentifier(code);
    const res = await lookupAction(scanned.value);
    if (!res.ok) return setFeedback({ ok: false, text: res.error });
    const r = res.data;
    if (r.match === "device") {
      if (r.branch_id !== branchId || r.status !== "IN_STOCK") {
        return setFeedback({ ok: false, text: `That phone isn't in stock at this branch (${r.status.toLowerCase().replace("_", " ")}).` });
      }
      const added = cart.addDevice(r.variant_id, r.device_id, scanned.value);
      return setFeedback(added ? { ok: true, text: `Added ${byId.get(r.variant_id)?.label ?? "phone"}.` } : { ok: false, text: "That phone is already in the cart." });
    }
    if (r.match === "variant") {
      const v = byId.get(r.variant_id);
      if (v?.tracking === "SERIALIZED") return setFeedback({ ok: false, text: "Scan the phone's IMEI to sell that exact unit." });
      cart.addQuantity(r.variant_id);
      return setFeedback({ ok: true, text: `Added ${v?.label ?? "item"}.` });
    }
    setFeedback({
      ok: false,
      text: r.match === "model" ? "That code matches several products: scan the IMEI or the box barcode." : "Unknown code. Check it, or receive the product first.",
    });
  }

  function addPayment() {
    const amount = Math.round(Number(amountValue) * 100) / 100;
    if (!methodId || !Number.isFinite(amount) || amount <= 0 || amount > remaining) {
      return setFeedback({ ok: false, text: `Enter an amount up to the remaining ${formatAed(remaining)}.` });
    }
    cart.addPayment({ methodId, amount, reference: reference.trim() });
    setAmountText(null);
    setReference("");
  }

  async function complete() {
    setBusy(true);
    let res: Awaited<ReturnType<typeof completeSaleAction>>;
    try {
      res = await completeSaleAction(branchId, {
      items: cart.lines.map((l) => ({
        variant_id: l.variantId,
        ...(l.deviceId ? { device_unit_id: l.deviceId } : {}),
        quantity: l.quantity,
        discount: l.discount,
      })),
      payments: cart.payments.map((p) => ({ method_id: p.methodId, amount: p.amount, ...(p.reference ? { reference: p.reference } : {}) })),
      customerName: customer.trim(),
      idempotencyKey: cart.idempotencyKey,
    });
    } catch {
      // The sale may or may not have been saved. The cart and its key are kept, so retrying is safe.
      return setFeedback({ ok: false, text: "Connection problem. Check the connection and press Complete sale again: it won't be recorded twice." });
    } finally {
      setBusy(false);
    }
    if (!res.ok) return setFeedback({ ok: false, text: res.error });
    cart.reset();
    router.push(`/b/${encodeURIComponent(branchCode)}/sales/${res.saleId}`);
  }

  const methodName = (id: string) => methods.find((m) => m.id === id)?.name ?? "";

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      {/* minmax(0,1fr) + min-w-0: the cart column shrinks (its table scrolls) so the payment panel stays on screen. */}
      <div className="flex min-w-0 flex-col gap-4">
        <ScanInput onScan={onScan} inputRef={scanRef} />
        {feedback &&
          (feedback.ok ? (
            <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">{feedback.text}</p>
          ) : (
            <p role="alert" className="text-sm text-destructive">{feedback.text}</p>
          ))}
        {cart.lines.length === 0 ? (
          <p className="text-sm text-muted-foreground">Scan a phone&apos;s IMEI or a product barcode to start a sale.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead className="text-right">Price</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead>Discount (AED)</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {priced.map(({ line, variant }) => {
                const price = variant?.price ?? 0;
                const max = canDiscount ? maxDiscount(price, line.quantity, maxDiscountPct) : 0;
                const t = lineTotals({ unitPrice: price, quantity: line.quantity, discount: line.discount }, vatRate);
                return (
                  <TableRow key={line.key}>
                    <TableCell>
                      <span className="font-medium">{variant?.label}</span>
                      <span className="block font-mono text-xs text-muted-foreground">
                        {variant?.sku}
                        {line.imei && ` · ${line.imei}`}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatAed(price)}</TableCell>
                    <TableCell className="text-right">
                      {line.deviceId ? (
                        "1"
                      ) : (
                        <Input
                          aria-label={`Quantity for ${variant?.sku}`}
                          type="number"
                          min={1}
                          className="ml-auto h-8 w-16 text-right"
                          defaultValue={line.quantity}
                          key={`${line.key}-${line.quantity}`}
                          onBlur={(e) => {
                            const q = Math.max(1, Math.floor(Number(e.currentTarget.value) || 1));
                            if (q !== line.quantity) cart.setQuantity(line.key, q);
                          }}
                        />
                      )}
                    </TableCell>
                    <TableCell>
                      <Input
                        aria-label={`Discount for ${variant?.sku}`}
                        type="number"
                        min={0}
                        step="0.01"
                        className="h-8 w-24"
                        disabled={!canDiscount}
                        defaultValue={line.discount ? line.discount.toFixed(2) : ""}
                        key={`${line.key}-d-${line.discount}`}
                        onBlur={(e) => {
                          const raw = Number(e.currentTarget.value || 0);
                          const d = Math.min(max, Math.max(0, Math.round(raw * 100) / 100));
                          e.currentTarget.value = d ? d.toFixed(2) : "";
                          if (d !== line.discount) cart.setDiscount(line.key, d);
                        }}
                      />
                      <span className="text-xs text-muted-foreground">{canDiscount ? `max ${formatAed(max)}` : "No discount permission"}</span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatAed(t.gross)}</TableCell>
                    <TableCell className="text-right">
                      <Button type="button" variant="ghost" size="sm" aria-label={`Remove ${variant?.sku}`} onClick={() => cart.removeLine(line.key)}>
                        Remove
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      <aside className="flex flex-col gap-4">
        <section aria-label="Totals" className="rounded-lg border p-4 text-sm">
          <dl className="grid grid-cols-[1fr_auto] gap-y-1 tabular-nums">
            <dt>Subtotal</dt>
            <dd className="text-right">{formatAed(totals.subtotal)}</dd>
            <dt>Discount</dt>
            <dd className="text-right">−{formatAed(totals.discount)}</dd>
            <dt className="text-muted-foreground">VAT ({Math.round(vatRate * 10000) / 100}%) included</dt>
            <dd className="text-right text-muted-foreground">{formatAed(totals.vat)}</dd>
            <dt className="text-base font-semibold">Total</dt>
            <dd className="text-right text-base font-semibold">{formatAed(totals.gross)}</dd>
          </dl>
        </section>

        <section aria-label="Payment" className="flex flex-col gap-3 rounded-lg border p-4 text-sm">
          <p className="font-medium">Payment</p>
          {cart.payments.map((p, i) => (
            <div key={i} className="flex items-center justify-between gap-2">
              <span>
                {methodName(p.methodId)} {p.reference && <span className="text-muted-foreground">· {p.reference}</span>}
              </span>
              <span className="flex items-center gap-1 tabular-nums">
                {formatAed(p.amount)}
                <Button type="button" variant="ghost" size="sm" aria-label={`Remove ${methodName(p.methodId)} payment`} onClick={() => cart.removePayment(i)}>
                  ×
                </Button>
              </span>
            </div>
          ))}
          <p className="font-medium tabular-nums">Remaining: {formatAed(Math.max(remaining, 0))}</p>
          {remaining > 0 && cart.lines.length > 0 && (
            <>
              <RadioGroup aria-label="Payment method" value={methodId} onValueChange={(v) => setMethodId(String(v))} className="grid grid-cols-2 gap-2">
                {methods.map((m) => (
                  <label key={m.id} className="flex items-center gap-2">
                    <RadioGroupItem value={m.id} />
                    <span>{m.name}</span>
                  </label>
                ))}
              </RadioGroup>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="amount">Amount</Label>
                <Input id="amount" type="number" min={0} step="0.01" value={amountValue} onChange={(e) => setAmountText(e.target.value)} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="reference">Reference</Label>
                <Input id="reference" maxLength={120} placeholder="Optional (e.g. Tabby order ID)" value={reference} onChange={(e) => setReference(e.target.value)} />
              </div>
              <Button type="button" variant="outline" onClick={addPayment}>
                Add payment
              </Button>
            </>
          )}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="customer">Customer name</Label>
            <Input id="customer" maxLength={120} placeholder="Optional" value={customer} onChange={(e) => setCustomer(e.target.value)} />
          </div>
          <Button type="button" disabled={busy || cart.lines.length === 0 || remaining !== 0} onClick={complete}>
            {busy ? "Saving…" : "Complete sale"}
          </Button>
          <p className="text-xs text-muted-foreground">Payments are recorded here, not charged. Take the payment on the terminal or app first.</p>
        </section>
      </aside>
    </div>
  );
}
