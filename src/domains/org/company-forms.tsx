"use client";

import type { ReactNode } from "react";
import { ActionForm } from "@/components/action-form";
import { saveCompanyAction, savePaymentMethodAction } from "./company-actions";

const input = "h-8 rounded-md border bg-background px-2 text-sm";

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="flex flex-col gap-1">
    {label}
    {children}
  </label>
);
const text = (f: FormData, k: string) => String(f.get(k) ?? "");

export function CompanyForm({ name, vatPct }: { name: string; vatPct: number }) {
  return (
    <ActionForm label="Company" submit={(f) => saveCompanyAction({ name: text(f, "name"), vatPct: text(f, "vat") })}>
      <Field label="Company name">
        <input name="name" required minLength={2} maxLength={120} defaultValue={name} className={`${input} w-64`} />
      </Field>
      <Field label="VAT rate (%)">
        <input name="vat" type="number" min={0} max={25} step="0.01" required defaultValue={vatPct} className={`${input} w-24`} />
      </Field>
    </ActionForm>
  );
}

type Method = { id: string; code: string; name: string; feePct: number; isActive: boolean };

export function PaymentMethodForm({ method }: { method: Method | null }) {
  const label = method ? `Payment method ${method.name}` : "New payment method";
  return (
    <ActionForm
      label={label}
      submit={(f) =>
        savePaymentMethodAction({
          id: method?.id ?? null,
          code: method?.code ?? text(f, "code"),
          name: text(f, "name"),
          feePct: text(f, "fee"),
          isActive: method ? f.get("active") === "on" : true,
        })
      }
    >
      {!method && (
        <Field label="Code">
          <input name="code" required maxLength={20} placeholder="APPLE_PAY" className={`${input} w-32`} />
        </Field>
      )}
      <Field label="Name">
        <input name="name" required maxLength={40} defaultValue={method?.name ?? ""} className={`${input} w-40`} />
      </Field>
      <Field label="Fee (%)">
        <input name="fee" type="number" min={0} max={100} step="0.01" required defaultValue={method?.feePct ?? 0} className={`${input} w-20`} />
      </Field>
      {method && (
        <label className="flex items-center gap-1.5 self-center">
          <input type="checkbox" name="active" defaultChecked={method.isActive} className="size-4" />
          Offered at the till
        </label>
      )}
    </ActionForm>
  );
}
