"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ActionForm } from "@/components/action-form";
import { createModelAction, createVariantAction, saveSpecsAction, setBranchPriceAction, updateVariantAction } from "./actions";
import type { CatalogVariant } from "./queries";
import { SPEC_FORM } from "./spec-fields";

const input = "h-8 rounded-md border bg-background px-2 text-sm";

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="flex flex-col gap-1">
    {label}
    {children}
  </label>
);
const text = (f: FormData, k: string) => String(f.get(k) ?? "");

export function NewModelForm({
  branchCode,
  brands,
  defaults,
}: {
  branchCode: string;
  brands: string[];
  /** Pre-filled from an outside IMEI lookup ("Not in your catalog yet: add it"). */
  defaults?: { brand: string; model: string };
}) {
  const router = useRouter();
  return (
    <ActionForm
      label="New model"
      submit={(f) => createModelAction({ brand: text(f, "brand"), name: text(f, "name") })}
      onDone={(r) => router.push(`/b/${encodeURIComponent(branchCode)}/catalog/${r.id}`)}
    >
      <Field label="Brand">
        <input name="brand" list="brand-names" required maxLength={80} defaultValue={defaults?.brand} className={input} />
        <datalist id="brand-names">
          {brands.map((b) => (
            <option key={b} value={b} />
          ))}
        </datalist>
      </Field>
      <Field label="Model">
        <input name="name" required maxLength={120} defaultValue={defaults?.model} className={input} />
      </Field>
    </ActionForm>
  );
}

const CONDITIONS = [
  ["NEW", "New"],
  ["OPEN_BOX", "Open box"],
  ["REFURBISHED", "Refurbished"],
  ["USED", "Used"],
] as const;

export function NewVariantForm({ modelId }: { modelId: string }) {
  const [tracking, setTracking] = useState<"SERIALIZED" | "QUANTITY">("SERIALIZED");
  return (
    <ActionForm
      label="New SKU"
      resetOnSuccess
      submit={(f) =>
        createVariantAction({
          modelId,
          sku: text(f, "sku"),
          ramGb: text(f, "ram"),
          storageGb: text(f, "storage"),
          color: text(f, "color"),
          condition: text(f, "condition") as "NEW",
          tracking,
          imeiCount: tracking === "SERIALIZED" ? text(f, "imeis") : 0,
          price: text(f, "price"),
        })
      }
    >
      <Field label="SKU">
        <input name="sku" required maxLength={64} pattern="\S+" className={input} />
      </Field>
      <Field label="RAM (GB)">
        <input name="ram" type="number" min={1} className={`${input} w-20`} />
      </Field>
      <Field label="Storage (GB)">
        <input name="storage" type="number" min={1} className={`${input} w-24`} />
      </Field>
      <Field label="Colour">
        <input name="color" maxLength={40} className={`${input} w-28`} />
      </Field>
      <Field label="Condition">
        <select name="condition" className={input}>
          {CONDITIONS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Tracking">
        <select name="tracking" value={tracking} onChange={(e) => setTracking(e.target.value as typeof tracking)} className={input}>
          <option value="SERIALIZED">Each unit by IMEI</option>
          <option value="QUANTITY">Counted (quantity)</option>
        </select>
      </Field>
      {tracking === "SERIALIZED" && (
        <Field label="IMEIs per phone">
          <select name="imeis" defaultValue="1" className={input}>
            <option value="1">1</option>
            <option value="2">2 (dual SIM)</option>
            <option value="0">0 (serial only)</option>
          </select>
        </Field>
      )}
      <Field label="Price (AED, incl. VAT)">
        <input name="price" type="number" min={0} step="0.01" required className={`${input} w-28`} />
      </Field>
    </ActionForm>
  );
}

export function BranchPriceForm({ variant, branchId, branchName }: { variant: CatalogVariant; branchId: string; branchName: string }) {
  return (
    <ActionForm
      label={`Price at ${branchName} for ${variant.sku}`}
      submit={(f) => setBranchPriceAction({ variantId: variant.id, branchId, price: text(f, "branchPrice") })}
    >
      <Field label={`${branchName} price`}>
        <input name="branchPrice" type="number" min={0} step="0.01" placeholder={String(variant.defaultPrice)} defaultValue={variant.branchPrice ?? ""} className={`${input} w-28`} />
      </Field>
      <span className="self-center text-xs text-muted-foreground">Blank = default price</span>
    </ActionForm>
  );
}

/** Company-wide edits, for all-branch roles. */
export function VariantEditForm({ variant }: { variant: CatalogVariant }) {
  return (
    <ActionForm
      label={`Edit ${variant.sku}`}
      submit={(f) =>
        updateVariantAction({
          id: variant.id,
          price: text(f, "price"),
          color: text(f, "color"),
          condition: text(f, "condition") as "NEW",
          isActive: f.get("active") === "on",
        })
      }
    >
      <Field label="Default price (all branches)">
        <input name="price" type="number" min={0} step="0.01" required defaultValue={variant.defaultPrice} className={`${input} w-28`} />
      </Field>
      <Field label="Colour">
        <input name="color" maxLength={40} defaultValue={variant.color ?? ""} className={`${input} w-24`} />
      </Field>
      <Field label="Condition">
        <select name="condition" defaultValue={variant.condition} className={input}>
          {CONDITIONS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </Field>
      <label className="flex items-center gap-1.5 self-center">
        <input type="checkbox" name="active" defaultChecked={variant.isActive} className="size-4" />
        For sale at all branches
      </label>
      {variant.isActive && variant.onHandAll > 0 && (
        <span className="w-full text-xs text-muted-foreground">
          Unticking archives it everywhere: the {variant.onHandAll} on hand across all branches can&apos;t be sold or received until it&apos;s restored.
        </span>
      )}
    </ActionForm>
  );
}

export function SpecsForm({ modelId, specs, source }: { modelId: string; specs: Record<string, unknown>; source: string | null }) {
  return (
    <ActionForm
      label="Specs"
      className="grid gap-2 text-sm sm:grid-cols-3"
      submit={(f) => {
        const out: Record<string, unknown> = {};
        for (const [key, , kind] of SPEC_FORM) {
          const raw = text(f, key).trim();
          if (raw === "") continue; // blank = not verified
          out[key] = kind === "number" ? Number(raw) : kind === "bool" ? raw === "yes" : raw;
        }
        return saveSpecsAction({ modelId, source: text(f, "source"), specs: out });
      }}
    >
      {SPEC_FORM.map(([key, label, kind]) => {
        const v = specs[key];
        return (
          <Field key={key} label={label}>
            {kind === "bool" ? (
              <select name={key} defaultValue={v === true ? "yes" : v === false ? "no" : ""} className={input}>
                <option value="">Not verified</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            ) : Array.isArray(kind) ? (
              <select name={key} defaultValue={typeof v === "string" ? v : ""} className={input}>
                <option value="">Not verified</option>
                {kind.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            ) : (
              <input name={key} type={kind === "number" ? "number" : "text"} step="any" defaultValue={v == null ? "" : String(v)} className={input} />
            )}
          </Field>
        );
      })}
      <Field label="Source of these specs">
        <input name="source" required minLength={3} maxLength={200} defaultValue={source ?? ""} placeholder="e.g. Manufacturer spec sheet" className={input} />
      </Field>
    </ActionForm>
  );
}
