"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TableCell, TableRow } from "@/components/ui/table";
import { releaseQuarantineAction } from "./actions";
import type { QuarantineRow as Row } from "./queries";

export function QuarantineRow({ branchId, row }: { branchId: string; row: Row }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [quantity, setQuantity] = useState(row.quantity);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function release(restock: boolean) {
    setBusy(true);
    setError(null);
    let res: { ok: true } | { ok: false; error: string };
    try {
      res = await releaseQuarantineAction(branchId, { variantId: row.variantId, deviceId: row.deviceId, quantity, restock, reason, key });
    } catch {
      res = { ok: false, error: "Connection problem. Check the connection and try again: it won't be recorded twice." };
    } finally {
      setBusy(false);
    }
    if (!res.ok) return setError(res.error);
    setKey(crypto.randomUUID());
    router.refresh();
  }

  return (
    <TableRow>
      <TableCell>
        <span className="font-medium">{row.label}</span>
        <span className="block font-mono text-xs text-muted-foreground">
          {row.sku}
          {row.identifiers.length > 0 && ` · ${row.identifiers.join(" / ")}`}
        </span>
      </TableCell>
      <TableCell className="text-right">
        {row.deviceId ? (
          "1"
        ) : (
          <Input
            aria-label={`Quantity for ${row.sku}`}
            type="number"
            min={1}
            max={row.quantity}
            className="ml-auto h-8 w-16 text-right"
            value={quantity}
            onChange={(e) => setQuantity(Math.min(row.quantity, Math.max(1, Math.floor(Number(e.target.value) || 1))))}
          />
        )}
      </TableCell>
      <TableCell>
        <Input aria-label={`Reason for ${row.sku}`} placeholder="e.g. Inspected, works fine" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </TableCell>
      <TableCell className="text-right">
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" disabled={busy} onClick={() => release(true)}>
            Back to stock
          </Button>
          <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={() => release(false)}>
            Write off
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}
