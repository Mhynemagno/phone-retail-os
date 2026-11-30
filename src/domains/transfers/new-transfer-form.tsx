"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { requestTransferAction } from "./actions";

type Props = {
  branchCode: string;
  currentBranchId: string;
  branches: Array<{ id: string; name: string; code: string }>;
  products: Array<{ id: string; sku: string; label: string }>;
};

export function NewTransferForm({ branchCode, currentBranchId, branches, products }: Props) {
  const [key] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await requestTransferAction(branchCode, key, new FormData(e.currentTarget));
      if (res && !res.ok) setError(res.error);
    } catch (err) {
      // Successful requests redirect (thrown by Next); anything else is a connection problem.
      if (!(err instanceof Error && err.message.includes("NEXT_REDIRECT"))) setError("Connection problem. Try again: it won't be duplicated.");
      else throw err;
    } finally {
      setBusy(false);
    }
  }

  const branchRadios = (name: "from" | "to", label: string, defaultValue: string) => (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">{label}</legend>
      <RadioGroup name={name} aria-label={label} defaultValue={defaultValue} className="flex flex-wrap gap-3">
        {branches.map((b) => (
          <label key={b.id} className="flex items-center gap-2 text-sm">
            <RadioGroupItem value={b.id} />
            <span>{b.name}</span>
          </label>
        ))}
      </RadioGroup>
    </fieldset>
  );

  return (
    <form onSubmit={onSubmit} className="flex max-w-2xl flex-col gap-5">
      {branchRadios("from", "From", "")}
      {branchRadios("to", "To", currentBranchId)}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Products and quantities</legend>
        {products.map((p) => (
          <label key={p.id} className="flex items-center justify-between gap-3 text-sm">
            <span>
              {p.label} <span className="font-mono text-xs text-muted-foreground">{p.sku}</span>
            </span>
            <Input aria-label={`Quantity of ${p.sku}`} name={`qty:${p.id}`} type="number" min={0} step="1" className="h-8 w-20" />
          </label>
        ))}
      </fieldset>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="note">Note</Label>
        <Input id="note" name="note" maxLength={500} placeholder="Optional" />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" disabled={busy}>
          {busy ? "Sending…" : "Request transfer"}
        </Button>
      </div>
    </form>
  );
}
