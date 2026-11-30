"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { classifyIdentifier, normalizeScan, type ClassifiedIdentifier } from "@/domains/lookup/identifiers";
import { createScanGate, type ScanSource } from "@/domains/lookup/scan-gate";
import {
  addIdentifierAction,
  addItemAction,
  cancelReceiptAction,
  commitReceiptAction,
  lookupAction,
  mapIdentifierAction,
  removeLineAction,
  setLineAction,
} from "./actions";
import type { CatalogVariant, Receipt } from "./queries";
import { ScanInput } from "./scan-input";

type Picker = {
  title: string;
  description: string;
  variants: CatalogVariant[];
  scanned: ClassifiedIdentifier;
  canRemember: boolean;
};

const REMEMBER_KIND = { IMEI: "TAC", GTIN: "GTIN", TEXT: "MODEL_NUMBER" } as const;

function beep(ok: boolean) {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    osc.frequency.value = ok ? 880 : 220;
    osc.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.08 : 0.25));
  } catch {
    // Audio is a nicety; visual feedback is always shown.
  }
}

export function ReceiptEditor({ receipt, catalog, branchCode }: { receipt: Receipt; catalog: CatalogVariant[]; branchCode: string }) {
  const router = useRouter();
  const byId = useMemo(() => new Map(catalog.map((v) => [v.id, v])), [catalog]);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [choice, setChoice] = useState("");
  const [remember, setRemember] = useState(false);
  const [pendingSerial, setPendingSerial] = useState<string | null>(null); // box barcode scanned; waiting for its IMEI
  const gate = useRef(createScanGate());
  const queue = useRef(Promise.resolve());
  const commitKey = useRef(crypto.randomUUID());
  const linesRef = useRef(receipt.lines);
  useEffect(() => {
    linesRef.current = receipt.lines;
  }, [receipt.lines]);

  // Scans and edits run one at a time, in order, so fast scanning never races itself.
  const enqueue = useCallback((task: () => Promise<void>) => {
    queue.current = queue.current.then(task).catch(() => setFeedback({ ok: false, text: "Something went wrong. Please try again." }));
  }, []);

  const report = useCallback((ok: boolean, text: string) => {
    setFeedback({ ok, text });
    beep(ok);
  }, []);

  const add = useCallback(
    async (variantId: string, scanned: ClassifiedIdentifier) => {
      const v = byId.get(variantId);
      if (!v) return report(false, "That product isn't in the catalog.");
      let identifiers: string[] = [];
      if (v.tracking === "SERIALIZED") {
        if (scanned.kind !== "IMEI") {
          setPendingSerial(variantId);
          return report(true, `Now scan the IMEI of this ${v.label}.`);
        }
        identifiers = [scanned.value];
      }
      const cost = linesRef.current.find((l) => l.variantId === variantId)?.unitCost ?? null;
      const res = await addItemAction(receipt.id, variantId, identifiers, v.tracking === "QUANTITY" ? cost : null);
      if (!res.ok) return report(false, res.error);
      report(true, `Added ${v.label}${identifiers[0] ? ` (${identifiers[0]})` : ""}.`);
      router.refresh();
    },
    [byId, receipt.id, report, router],
  );

  const onScan = useCallback(
    (raw: string, source: ScanSource) => {
      const code = normalizeScan(raw);
      if (!code || !gate.current.accept(code, source)) return;
      enqueue(async () => {
        const scanned = classifyIdentifier(code);
        if (pendingSerial && scanned.kind === "IMEI") {
          setPendingSerial(null);
          return add(pendingSerial, scanned);
        }
        const res = await lookupAction(scanned.value);
        if (!res.ok) return report(false, res.error);
        const r = res.data;
        if (r.match === "device") return report(false, `Already in stock (${scanned.value}).`);
        if (r.match === "variant") return add(r.variant_id, scanned);
        const variants =
          r.match === "model"
            ? r.variant_ids.flatMap((id) => byId.get(id) ?? [])
            : catalog.filter((v) => scanned.kind !== "IMEI" || v.tracking === "SERIALIZED");
        setChoice("");
        setRemember(false);
        setPicker({
          title: r.match === "model" ? "Which product is this?" : "We don't know this code yet",
          description:
            r.match === "model"
              ? "This model comes in several versions. Choose the one on the box."
              : `Choose the product for ${scanned.value}. Tick "Remember" so it's recognised next time.`,
          variants,
          scanned,
          canRemember: r.match === "none",
        });
      });
    },
    [add, byId, catalog, enqueue, pendingSerial, report],
  );

  function confirmPicker() {
    if (!picker || !choice) return;
    const { scanned, canRemember } = picker;
    setPicker(null);
    enqueue(async () => {
      if (canRemember && remember) {
        const mapped = await mapIdentifierAction(REMEMBER_KIND[scanned.kind], scanned.value, choice);
        if (!mapped.ok) report(false, mapped.error);
      }
      await add(choice, scanned);
    });
  }

  function mutate(action: () => Promise<{ ok: boolean; error?: string }>) {
    enqueue(async () => {
      const res = await action();
      if (!res.ok) return report(false, res.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  const units = receipt.lines.reduce((n, l) => n + l.quantity, 0);

  return (
    <div className="flex flex-col gap-4">
      <ScanInput onScan={onScan} />
      {feedback &&
        (feedback.ok ? (
          <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">
            {feedback.text}
          </p>
        ) : (
          <p role="alert" className="text-sm text-destructive">
            {feedback.text}
          </p>
        ))}

      {receipt.lines.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing scanned yet. Scanned items stay here until you confirm.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead>IMEI / serial</TableHead>
              <TableHead className="text-right">Qty</TableHead>
              <TableHead>Unit cost (AED)</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {receipt.lines.map((line) => {
              const imeis = line.identifiers.filter((i) => i.type === "IMEI");
              return (
                <TableRow key={line.id}>
                  <TableCell>
                    <span className="font-medium">{line.label}</span>
                    <span className="block font-mono text-xs text-muted-foreground">{line.sku}</span>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col gap-1 font-mono text-xs">
                      {line.identifiers.map((i) => (
                        <span key={i.value}>{i.value}</span>
                      ))}
                      {line.tracking === "SERIALIZED" && imeis.length === 1 && line.identifiers.length === 1 && (
                        <Input
                          aria-label={`Second IMEI for ${imeis[0].value}`}
                          placeholder="Dual SIM? Scan 2nd IMEI"
                          className="h-7 max-w-56 text-xs"
                          onKeyDown={(e) => {
                            if (e.key !== "Enter") return;
                            e.preventDefault();
                            const value = normalizeScan(e.currentTarget.value);
                            e.currentTarget.value = "";
                            if (value) mutate(() => addIdentifierAction(line.id, value));
                          }}
                        />
                      )}
                    </div>
                  </TableCell>
                  <TableCell aria-label="Quantity" className="text-right tabular-nums">
                    {line.quantity}
                  </TableCell>
                  <TableCell>
                    <Input
                      aria-label={`Unit cost for ${line.sku}`}
                      type="number"
                      min={0}
                      step="0.01"
                      className="h-8 w-28"
                      defaultValue={line.unitCost ?? ""}
                      key={`${line.id}-${line.unitCost}`}
                      onBlur={(e) => {
                        const next = e.currentTarget.value === "" ? null : Number(e.currentTarget.value);
                        if (next !== line.unitCost && (next === null || Number.isFinite(next))) {
                          mutate(() => setLineAction(line.id, line.quantity, next));
                        }
                      }}
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove ${line.sku}`}
                      onClick={() => mutate(() => removeLineAction(line.id))}
                    >
                      Remove
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          disabled={receipt.lines.length === 0}
          onClick={() =>
            enqueue(async () => {
              const res = await commitReceiptAction(receipt.id, commitKey.current);
              if (!res.ok) return report(false, res.error);
              router.push(`/b/${encodeURIComponent(branchCode)}/inventory`);
            })
          }
        >
          Confirm receipt{units ? ` (${units} ${units === 1 ? "unit" : "units"})` : ""}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            enqueue(async () => {
              const res = await cancelReceiptAction(receipt.id);
              if (!res.ok) return report(false, res.error);
              router.push(`/b/${encodeURIComponent(branchCode)}/inventory/receive`);
            })
          }
        >
          Discard session
        </Button>
      </div>

      <Dialog open={!!picker} onOpenChange={(open) => !open && setPicker(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{picker?.title}</DialogTitle>
            <DialogDescription>{picker?.description}</DialogDescription>
          </DialogHeader>
          <RadioGroup value={choice} onValueChange={(v) => setChoice(String(v))} className="flex max-h-72 flex-col gap-2 overflow-y-auto">
            {picker?.variants.map((v) => (
              <label key={v.id} className="flex items-center gap-2 text-sm">
                <RadioGroupItem value={v.id} />
                <span>
                  {v.label} <span className="font-mono text-xs text-muted-foreground">{v.sku}</span>
                </span>
              </label>
            ))}
          </RadioGroup>
          {picker?.canRemember && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={remember} onCheckedChange={(c) => setRemember(Boolean(c))} />
              <span>Remember this code for next time</span>
            </label>
          )}
          <DialogFooter>
            <Button type="button" disabled={!choice} onClick={confirmPicker}>
              Add
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
