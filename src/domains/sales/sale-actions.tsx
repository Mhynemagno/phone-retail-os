"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { processReturnAction, voidSaleAction } from "./actions";
import { formatAed } from "./money";
type RefundMethod = { id: string; name: string; refundable: number };

type Item = { id: string; sku: string; label: string; quantity: number; remaining: number; gross: number };

/** Same telescoping split as process_return: returns of a line over several visits add up to the line exactly. */
function refundFor(i: Item, q: number) {
  const fils = Math.round(i.gross * 100);
  const before = i.quantity - i.remaining;
  const upTo = (n: number) => Math.round((fils * n) / i.quantity);
  return (upTo(before + q) - upTo(before)) / 100;
}

export function SaleActions({
  saleId,
  items,
  methods,
  canReturn,
  canVoid,
}: {
  saleId: string;
  items: Item[];
  methods: RefundMethod[];
  canReturn: boolean;
  canVoid: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"none" | "return" | "void">("none");
  const [qty, setQty] = useState<Record<string, number>>({});
  const [methodId, setMethodId] = useState("");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refund = items.reduce((n, i) => n + refundFor(i, qty[i.id] ?? 0), 0);
  const returnable = items.filter((i) => i.remaining > 0);
  if (!canVoid && !(canReturn && returnable.length)) return null;

  async function run(action: () => Promise<{ ok: boolean; error?: string }>) {
    setBusy(true);
    setError(null);
    let res: { ok: boolean; error?: string };
    try {
      res = await action();
    } catch {
      res = { ok: false, error: "Connection problem. Check the connection and try again: it won't be recorded twice." };
    } finally {
      setBusy(false);
    }
    if (!res.ok) return setError(res.error ?? "Something went wrong.");
    setMode("none");
    setQty({});
    setReason("");
    setKey(crypto.randomUUID());
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-3 print:hidden">
      <div className="flex flex-wrap gap-2">
        {canReturn && returnable.length > 0 && (
          <Button type="button" variant="outline" onClick={() => setMode(mode === "return" ? "none" : "return")}>
            Return items
          </Button>
        )}
        {canVoid && (
          <Button type="button" variant="outline" onClick={() => setMode(mode === "void" ? "none" : "void")}>
            Void sale
          </Button>
        )}
      </div>

      {mode === "return" && (
        <section aria-label="Return" className="flex flex-col gap-3 rounded-lg border p-4 text-sm">
          {returnable.map((i) => (
            <div key={i.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {i.label} <span className="font-mono text-xs text-muted-foreground">{i.sku}</span>
              </span>
              <Input
                aria-label={`Return quantity for ${i.sku}`}
                type="number"
                min={0}
                max={i.remaining}
                className="h-8 w-20"
                value={qty[i.id] ?? ""}
                onChange={(e) => setQty({ ...qty, [i.id]: Math.min(i.remaining, Math.max(0, Math.floor(Number(e.target.value) || 0))) })}
              />
            </div>
          ))}
          <p id="refund-to" className="font-medium">Refund to (how the customer paid)</p>
          <RadioGroup aria-labelledby="refund-to" value={methodId} onValueChange={(v) => setMethodId(String(v))} className="grid grid-cols-2 gap-2">
            {methods.map((m) => (
              <label key={m.id} className="flex items-center gap-2">
                <RadioGroupItem value={m.id} />
                <span>
                  {m.name} <span className="text-xs text-muted-foreground">(up to {formatAed(m.refundable)})</span>
                </span>
              </label>
            ))}
          </RadioGroup>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="refund-ref">Refund reference</Label>
            <Input id="refund-ref" maxLength={120} placeholder="Optional" value={reference} onChange={(e) => setReference(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="return-reason">Reason</Label>
            <Input id="return-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <p className="font-medium tabular-nums">Refund {formatAed(refund)}</p>
          <p className="text-xs text-muted-foreground">Returned items go to quarantine until someone inspects them.</p>
          <Button
            type="button"
            disabled={busy || refund <= 0 || !methodId}
            onClick={() =>
              run(() =>
                processReturnAction(saleId, {
                  items: Object.entries(qty).filter(([, q]) => q > 0).map(([sale_item_id, quantity]) => ({ sale_item_id, quantity })),
                  methodId,
                  amount: Math.round(refund * 100) / 100,
                  reference: reference.trim(),
                  reason,
                  key,
                }),
              )
            }
          >
            Confirm return
          </Button>
        </section>
      )}

      {mode === "void" && (
        <section aria-label="Void" className="flex flex-col gap-3 rounded-lg border p-4 text-sm">
          <p>Voiding cancels the whole sale, puts the stock back and records refunds for every payment. Same-day only.</p>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="void-reason">Void reason</Label>
            <Input id="void-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <Button type="button" variant="destructive" disabled={busy} onClick={() => run(() => voidSaleAction(saleId, reason, key))}>
            Confirm void
          </Button>
        </section>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
