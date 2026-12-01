"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { lookupAction } from "@/domains/inventory/receiving/actions";
import { ScanInput } from "@/domains/inventory/receiving/scan-input";
import { classifyIdentifier, normalizeScan } from "@/domains/lookup/identifiers";
import {
  approveTransferAction,
  cancelTransferAction,
  closeTransferAction,
  dispatchTransferAction,
  receiveTransferAction,
} from "./actions";

type Item = { id: string; variantId: string; sku: string; label: string; serialized: boolean; requested: number; dispatched: number; received: number };
type Props = {
  transferId: string;
  status: string;
  items: Item[];
  can: { approve: boolean; cancel: boolean; dispatch: boolean; receive: boolean; close: boolean };
};
type Phone = { deviceId: string; imei: string };

export function TransferActions({ transferId, status, items, can }: Props) {
  const router = useRouter();
  const [phones, setPhones] = useState<Phone[]>([]);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const serializedVariants = new Set(items.filter((i) => i.serialized).map((i) => i.variantId));

  async function run(action: () => Promise<{ ok: boolean; error?: string }>) {
    setBusy(true);
    setMessage(null);
    let res: { ok: boolean; error?: string };
    try {
      res = await action();
    } catch {
      res = { ok: false, error: "Connection problem. Try again: it won't be recorded twice." };
    } finally {
      setBusy(false);
    }
    if (!res.ok) return setMessage({ ok: false, text: res.error ?? "Something went wrong." });
    setPhones([]);
    setQty({});
    setReason("");
    setKey(crypto.randomUUID());
    router.refresh();
  }

  async function onScan(raw: string) {
    const code = normalizeScan(raw);
    if (!code) return;
    const res = await lookupAction(classifyIdentifier(code).value);
    if (!res.ok) return setMessage({ ok: false, text: res.error });
    const r = res.data;
    if (r.match !== "device" || !serializedVariants.has(r.variant_id)) {
      return setMessage({ ok: false, text: `${code} isn't a phone on this transfer.` });
    }
    if (phones.some((p) => p.deviceId === r.device_id)) return setMessage({ ok: false, text: "Already scanned." });
    setPhones([...phones, { deviceId: r.device_id, imei: code }]);
    setMessage({ ok: true, text: `Scanned ${code}.` });
  }

  const phoneList = (label: string) =>
    phones.length > 0 && (
      <ul aria-label={label} className="flex flex-col gap-1 font-mono text-xs">
        {phones.map((p) => (
          <li key={p.deviceId} className="flex items-center gap-2">
            {p.imei}
            <Button type="button" variant="ghost" size="xs" onClick={() => setPhones(phones.filter((x) => x !== p))}>
              Remove
            </Button>
          </li>
        ))}
      </ul>
    );

  const qtyRows = (verb: string) =>
    items
      .filter((i) => !i.serialized && i.dispatched > i.received)
      .map((i) => (
        <label key={i.id} className="flex items-center justify-between gap-3">
          <span>
            {i.label} <span className="font-mono text-xs text-muted-foreground">{i.sku}</span> · {i.dispatched - i.received} still in transit
          </span>
          <Input
            aria-label={`${verb} quantity for ${i.sku}`}
            type="number"
            min={0}
            max={i.dispatched - i.received}
            className="h-8 w-20"
            value={qty[i.id] ?? ""}
            onChange={(e) => setQty({ ...qty, [i.id]: Math.min(i.dispatched - i.received, Math.max(0, Math.floor(Number(e.target.value) || 0))) })}
          />
        </label>
      ));
  const countedItems = () => Object.entries(qty).filter(([, q]) => q > 0).map(([item_id, quantity]) => ({ item_id, quantity }));
  const phonesOutstanding = items.some((i) => i.serialized && i.dispatched > i.received);

  const inTransit = status === "DISPATCHED" || status === "PARTIALLY_RECEIVED";
  const hasPhones = items.some((i) => i.serialized);

  return (
    <div className="flex flex-col gap-4">
      {status === "REQUESTED" && can.approve && (
        <div>
          <Button type="button" disabled={busy} onClick={() => run(() => approveTransferAction(transferId))}>
            Approve
          </Button>
          <p className="mt-1 text-xs text-muted-foreground">Approving reserves the stock here so it can&apos;t be sold meanwhile.</p>
        </div>
      )}

      {status === "APPROVED" && can.dispatch && (
        <section aria-label="Dispatch" className="flex flex-col gap-3 rounded-lg border p-4 text-sm">
          <p className="font-medium">Dispatch</p>
          {hasPhones && (
            <>
              <ScanInput onScan={onScan} />
              {phoneList("Phones to send")}
            </>
          )}
          <Button type="button" disabled={busy} onClick={() => run(() => dispatchTransferAction(transferId, phones.map((p) => p.deviceId), key))}>
            Dispatch
          </Button>
          <p className="text-xs text-muted-foreground">Once dispatched, the stock leaves this branch and can&apos;t be sold anywhere until it&apos;s received.</p>
        </section>
      )}

      {inTransit && can.receive && (
        <section aria-label="Receive" className="flex flex-col gap-3 rounded-lg border p-4 text-sm">
          <p className="font-medium">Receive</p>
          {qtyRows("Receive")}
          {phonesOutstanding && (
            <>
              <ScanInput onScan={onScan} />
              {phoneList("Phones received")}
            </>
          )}
          <Button
            type="button"
            disabled={busy}
            onClick={() =>
              run(() =>
                receiveTransferAction(
                  transferId,
                  countedItems(),
                  phones.map((p) => p.deviceId),
                  key,
                ),
              )
            }
          >
            Confirm received
          </Button>
        </section>
      )}

      {(status === "REQUESTED" || status === "APPROVED") && can.cancel && (
        <section aria-label="Cancel" className="flex flex-col gap-2 rounded-lg border p-4 text-sm">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="transfer-reason">Reason</Label>
            <Input id="transfer-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <Button type="button" variant="outline" className="self-start" disabled={busy} onClick={() => run(() => cancelTransferAction(transferId, reason))}>
            Cancel transfer
          </Button>
        </section>
      )}

      {inTransit && can.close && (
        <section aria-label="Close transfer" className="flex flex-col gap-3 rounded-lg border p-4 text-sm">
          <p className="font-medium">Close transfer</p>
          <p className="text-xs text-muted-foreground">
            Count the boxes and scan the phones that are physically back here. Anything not counted or scanned is written off as lost.
          </p>
          {qtyRows("Returned")}
          {phonesOutstanding && (
            <>
              <ScanInput onScan={onScan} />
              {phoneList("Phones returned")}
            </>
          )}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="transfer-reason">Reason</Label>
            <Input id="transfer-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <Button
            type="button"
            variant="destructive"
            className="self-start"
            disabled={busy}
            onClick={() => run(() => closeTransferAction(transferId, countedItems(), phones.map((p) => p.deviceId), reason))}
          >
            Close transfer
          </Button>
        </section>
      )}

      {message &&
        (message.ok ? (
          <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">{message.text}</p>
        ) : (
          <p role="alert" className="text-sm text-destructive">{message.text}</p>
        ))}
    </div>
  );
}
