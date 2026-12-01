"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { adjustStockAction } from "./actions";
import { adjustInput, type AdjustInput } from "./adjust-schema";

type Option = { id: string; sku: string; label: string; onHand: number };

export function AdjustForm({ branchId, options }: { branchId: string; options: Option[] }) {
  const router = useRouter();
  const [key, setKey] = useState(() => crypto.randomUUID()); // one key per adjustment: a double-submit can't apply twice
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const form = useForm<AdjustInput>({
    resolver: zodResolver(adjustInput),
    defaultValues: { variantId: "", change: undefined as unknown as number, reason: "" },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setResult(null);
    const res = await adjustStockAction(branchId, values, key);
    if (!res.ok) return setResult({ ok: false, text: res.error });
    const sku = options.find((o) => o.id === values.variantId)?.sku ?? "";
    setKey(crypto.randomUUID());
    form.reset({ variantId: values.variantId, change: undefined as unknown as number, reason: "" });
    setResult({ ok: true, text: `Saved. ${sku} is now ${res.onHand}.` });
    router.refresh();
  });

  if (options.length === 0) return <p className="text-sm text-muted-foreground">No quantity-tracked products to adjust.</p>;

  return (
    <form onSubmit={onSubmit} className="flex max-w-xl flex-col gap-4" noValidate>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">Product</p>
        <Controller
          control={form.control}
          name="variantId"
          render={({ field }) => (
            <RadioGroup value={field.value} onValueChange={(v) => field.onChange(String(v))} className="flex flex-col gap-2">
              {options.map((o) => (
                <label key={o.id} className="flex items-center gap-2 text-sm">
                  <RadioGroupItem value={o.id} />
                  <span>
                    {o.label} <span className="font-mono text-xs text-muted-foreground">{o.sku}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">· {o.onHand} on hand</span>
                </label>
              ))}
            </RadioGroup>
          )}
        />
        {errors.variantId && <p role="alert" className="text-sm text-destructive">{errors.variantId.message}</p>}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="change">Change</Label>
        <Input id="change" type="number" step="1" className="w-32" placeholder="-1" {...form.register("change", { valueAsNumber: true })} />
        <p className="text-xs text-muted-foreground">Negative removes units (damaged, lost); positive adds (found in a count).</p>
        {errors.change && <p role="alert" className="text-sm text-destructive">{errors.change.message}</p>}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="reason">Reason</Label>
        <Input id="reason" maxLength={500} {...form.register("reason")} />
        {errors.reason && <p role="alert" className="text-sm text-destructive">{errors.reason.message}</p>}
      </div>
      {result &&
        (result.ok ? (
          <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">{result.text}</p>
        ) : (
          <p role="alert" className="text-sm text-destructive">{result.text}</p>
        ))}
      <div>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving…" : "Save adjustment"}
        </Button>
      </div>
    </form>
  );
}
