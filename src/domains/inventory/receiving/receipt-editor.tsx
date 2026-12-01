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
  type LookupResult,
  suggestModelAction,
} from "./actions";
import Link from "next/link";
import { matchCatalog } from "@/domains/lookup/external/match";
import type { CatalogVariant, Receipt } from "./queries";
import { ScanInput } from "./scan-input";

type Picker = {
  title: string;
  description: string;
  variants: CatalogVariant[];
  scanned: ClassifiedIdentifier;
  canRemember: boolean;
  /** Outside IMEI database's guess for an unknown phone: loading, none, or what it said and whether it's in the catalog. */
  suggestion?: "loading" | null | { brand: string; model: string; source: string; matched: number };
};

/** The newest phone line, so a dual-SIM phone's 2nd IMEI can attach to it even before the page refreshes. */
type OpenPhone = { lineId: string; variantId: string; tac: string };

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

/** Does a looked-up IMEI fit the product whose box was just scanned? Unknown TACs are trusted to the box. */
function fitsProduct(r: LookupResult, variantId: string) {
  if (r.match === "none") return true;
  if (r.match === "variant") return r.variant_id === variantId;
  if (r.match === "model") return r.variant_ids.includes(variantId);
  return false;
}

export function ReceiptEditor({
  receipt,
  catalog,
  branchCode,
  canAddProducts,
}: {
  receipt: Receipt;
  catalog: CatalogVariant[];
  branchCode: string;
  canAddProducts: boolean;
}) {
  const router = useRouter();
  const byId = useMemo(() => new Map(catalog.map((v) => [v.id, v])), [catalog]);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [choice, setChoice] = useState("");
  const [remember, setRemember] = useState(false);
  const [pending, setPendingState] = useState<string | null>(null);
  const [commitKey] = useState(() => crypto.randomUUID());
  const gate = useRef(createScanGate());
  const queue = useRef(Promise.resolve());
  const scanRef = useRef<HTMLInputElement>(null);
  // Refs read by queued tasks at run time (not at queue time), so they never act on stale state.
  const pendingRef = useRef<string | null>(null); // a box of a per-device product was scanned; waiting for its IMEI/serial
  const openPhoneRef = useRef<OpenPhone | null>(null);
  const pickerOpenRef = useRef(false);
  const linesRef = useRef(receipt.lines);
  const fieldRefs = useRef(new Map<string, { qty?: HTMLInputElement | null; cost?: HTMLInputElement | null }>());
  useEffect(() => {
    linesRef.current = receipt.lines;
  }, [receipt.lines]);

  const setPending = useCallback((variantId: string | null) => {
    pendingRef.current = variantId;
    setPendingState(variantId);
  }, []);

  // Scans and edits run one at a time, in order, so fast scanning never races itself.
  const enqueue = useCallback((task: () => Promise<void>) => {
    queue.current = queue.current
      .then(task)
      .catch(() => setFeedback({ ok: false, text: "Something went wrong. Please try again." }))
      .finally(() => {
        if (!pickerOpenRef.current) scanRef.current?.focus();
      });
  }, []);

  const report = useCallback((ok: boolean, text: string) => {
    setFeedback({ ok, text });
    beep(ok);
  }, []);

  /** Add one physical unit (with its identifiers) or one more of a quantity product. */
  const addUnit = useCallback(
    async (variantId: string, identifiers: string[]) => {
      const v = byId.get(variantId);
      if (!v) return report(false, "That product isn't in the catalog.");
      const cost = linesRef.current.find((l) => l.variantId === variantId)?.unitCost ?? null;
      const res = await addItemAction(receipt.id, variantId, identifiers, cost);
      if (!res.ok) return report(false, res.error);
      openPhoneRef.current =
        v.tracking === "SERIALIZED" && v.imeiCount === 2 && identifiers.length === 1 && /^\d{15}$/.test(identifiers[0])
          ? { lineId: res.data, variantId, tac: identifiers[0].slice(0, 8) }
          : null;
      report(true, `Added ${v.label}${identifiers[0] ? ` (${identifiers[0]})` : ""}.`);
      router.refresh();
    },
    [byId, receipt.id, report, router],
  );

  /** A product was identified from a scan: per-device products need their IMEI/serial; quantity products just count. */
  const receive = useCallback(
    async (variantId: string, scanned: ClassifiedIdentifier) => {
      const v = byId.get(variantId);
      if (!v) return report(false, "That product isn't in the catalog.");
      if (v.tracking === "SERIALIZED" && scanned.kind !== "IMEI") {
        setPending(variantId);
        return report(true, `Now scan the ${v.imeiCount === 0 ? "serial number" : "IMEI"} of this ${v.label}.`);
      }
      await addUnit(variantId, v.tracking === "SERIALIZED" ? [scanned.value] : []);
    },
    [addUnit, byId, report, setPending],
  );

  const handle = useCallback(
    async (scanned: ClassifiedIdentifier) => {
      const pendingId = pendingRef.current;
      if (pendingId) {
        const product = byId.get(pendingId);
        if (scanned.kind === "TEXT") {
          setPending(null);
          return addUnit(pendingId, [scanned.value]); // serial number for the box just scanned
        }
        if (scanned.kind === "IMEI") {
          const res = await lookupAction(scanned.value);
          if (!res.ok) return report(false, res.error);
          if (res.data.match === "device") return report(false, `Already in stock (${scanned.value}).`);
          if (!fitsProduct(res.data, pendingId)) {
            return report(false, `This IMEI belongs to a different model than the ${product?.label ?? "box"} you scanned.`);
          }
          setPending(null);
          return addUnit(pendingId, [scanned.value]);
        }
        setPending(null); // another box: start over with it
      }

      // A dual-SIM phone's 2nd IMEI attaches to the phone just scanned (same TAC).
      const open = openPhoneRef.current;
      if (open && scanned.kind === "IMEI" && scanned.tac === open.tac) {
        openPhoneRef.current = null;
        const res = await addIdentifierAction(open.lineId, scanned.value);
        if (!res.ok) return report(false, res.error);
        report(true, `Added 2nd IMEI (${scanned.value}).`);
        return router.refresh();
      }

      const res = await lookupAction(scanned.value);
      if (!res.ok) return report(false, res.error);
      const r = res.data;
      if (r.match === "device") return report(false, `Already in stock (${scanned.value}).`);
      if (r.match === "variant") return receive(r.variant_id, scanned);
      const variants =
        r.match === "model"
          ? r.variant_ids.flatMap((id) => byId.get(id) ?? [])
          : catalog.filter((v) => scanned.kind !== "IMEI" || (v.tracking === "SERIALIZED" && v.imeiCount > 0));
      setChoice("");
      setRemember(false);
      pickerOpenRef.current = true;
      const askOutside = r.match === "none" && scanned.kind === "IMEI";
      setPicker({
        title: r.match === "model" ? "Which product is this?" : "We don't know this code yet",
        description:
          r.match === "model"
            ? "This model comes in several versions. Choose the one on the box."
            : `Choose the product for ${scanned.value}. Tick "Remember" so it's recognised next time.`,
        variants,
        scanned,
        canRemember: r.match === "none",
        suggestion: askOutside ? "loading" : undefined,
      });
      if (askOutside) {
        // Look the phone up in the background (free list, then any outside database); the picker works meanwhile.
        void suggestModelAction(scanned.value)
          .then((s) => (s.ok ? s.data : null))
          .catch(() => null)
          .then((guess) => {
            const matches = guess ? matchCatalog(guess, variants) : [];
            setPicker((p) => {
              if (!p || p.scanned.value !== scanned.value) return p; // a different scan is open now
              const first = p.variants.filter((v) => matches.includes(v.id));
              return {
                ...p,
                variants: [...first, ...p.variants.filter((v) => !matches.includes(v.id))],
                suggestion: guess ? { ...guess, matched: matches.length } : null,
              };
            });
            if (matches.length === 1) {
              setChoice((c) => c || matches[0]);
              setRemember(true); // recognised locally from now on: no further outside lookups for this model
            }
          });
      }
    },
    [addUnit, byId, catalog, receive, report, router, setPending],
  );

  const onScan = useCallback(
    (raw: string, source: ScanSource) => {
      const code = normalizeScan(raw);
      if (!code || (source === "camera" && pickerOpenRef.current) || !gate.current.accept(code, source)) return;
      enqueue(() => handle(classifyIdentifier(code)));
    },
    [enqueue, handle],
  );

  function closePicker() {
    pickerOpenRef.current = false;
    setPicker(null);
    scanRef.current?.focus();
  }

  function confirmPicker() {
    if (!picker || !choice) return;
    const { scanned, canRemember } = picker;
    closePicker();
    enqueue(async () => {
      if (canRemember && remember) {
        const mapped = await mapIdentifierAction(REMEMBER_KIND[scanned.kind], scanned.value, choice);
        if (!mapped.ok) report(false, mapped.error);
      }
      await receive(choice, scanned);
    });
  }

  function mutate(action: () => Promise<{ ok: boolean; error?: string }>) {
    enqueue(async () => {
      const res = await action();
      if (!res.ok) return report(false, res.error ?? "Something went wrong.");
      router.refresh();
    });
  }

  /** Save a line's quantity and cost together, reading both fields when the save runs. */
  function saveLine(lineId: string, quantity: number) {
    mutate(() => {
      const f = fieldRefs.current.get(lineId);
      const qty = f?.qty ? Number(f.qty.value) : quantity;
      const costText = f?.cost?.value ?? "";
      const cost = costText === "" ? null : Number(costText);
      if (!Number.isInteger(qty) || qty < 0 || (cost !== null && !Number.isFinite(cost))) {
        return Promise.resolve({ ok: false, error: "Enter a whole quantity and a valid cost." });
      }
      return setLineAction(lineId, qty, cost);
    });
  }

  const units = receipt.lines.reduce((n, l) => n + l.quantity, 0);
  const pendingProduct = pending ? byId.get(pending) : null;

  return (
    <div className="flex flex-col gap-4">
      <ScanInput onScan={onScan} inputRef={scanRef} />
      {pendingProduct && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
          <span>
            Waiting for the IMEI or serial number of <strong>{pendingProduct.label}</strong>.
          </span>
          <Button type="button" size="sm" variant="outline" onClick={() => setPending(null)}>
            Cancel
          </Button>
        </div>
      )}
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
                          placeholder="Dual SIM? 2nd IMEI"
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
                  <TableCell className="text-right tabular-nums">
                    {line.tracking === "QUANTITY" ? (
                      <Input
                        aria-label={`Quantity for ${line.sku}`}
                        ref={(el) => {
                          fieldRefs.current.set(line.id, { ...fieldRefs.current.get(line.id), qty: el });
                        }}
                        type="number"
                        min={0}
                        step="1"
                        className="ml-auto h-8 w-20 text-right"
                        defaultValue={line.quantity}
                        key={`${line.id}-q-${line.quantity}`}
                        onBlur={(e) => {
                          if (Number(e.currentTarget.value) !== line.quantity) saveLine(line.id, line.quantity);
                        }}
                      />
                    ) : (
                      <span aria-label="Quantity">{line.quantity}</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Input
                      aria-label={`Unit cost for ${line.sku}`}
                      ref={(el) => {
                        fieldRefs.current.set(line.id, { ...fieldRefs.current.get(line.id), cost: el });
                      }}
                      type="number"
                      min={0}
                      step="0.01"
                      className="h-8 w-28"
                      defaultValue={line.unitCost ?? ""}
                      key={`${line.id}-c-${line.unitCost}`}
                      onBlur={(e) => {
                        const text = e.currentTarget.value;
                        if ((text === "" ? null : Number(text)) !== line.unitCost) saveLine(line.id, line.quantity);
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
              const res = await commitReceiptAction(receipt.id, commitKey);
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

      <Dialog open={!!picker} onOpenChange={(open) => !open && closePicker()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{picker?.title}</DialogTitle>
            <DialogDescription>{picker?.description}</DialogDescription>
          </DialogHeader>
          {picker?.suggestion === "loading" && (
            <p role="status" className="text-sm text-muted-foreground">
              Looking this phone up…
            </p>
          )}
          {picker?.suggestion && picker.suggestion !== "loading" && (
            <p role="status" className="text-sm">
              Looks like{" "}
              <strong>
                {picker.suggestion.brand} {picker.suggestion.model}
              </strong>{" "}
              <span className="text-muted-foreground">(from {picker.suggestion.source})</span>.{" "}
              {picker.suggestion.matched === 0 && !canAddProducts && "Not in your catalog yet: ask a manager to add it."}
              {picker.suggestion.matched === 0 && canAddProducts && (
                <Link
                  className="underline underline-offset-4"
                  href={`/b/${encodeURIComponent(branchCode)}/catalog?${new URLSearchParams({ brand: picker.suggestion.brand, model: picker.suggestion.model })}`}
                >
                  Not in your catalog yet: add it
                </Link>
              )}
            </p>
          )}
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
