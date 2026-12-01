"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Script from "next/script";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signupInput, type SignupInput } from "@/domains/org/signup";
import { signUp } from "./actions";

const FIELDS: Array<{ name: keyof SignupInput; label: string; type?: string; autoComplete?: string; hint?: string }> = [
  { name: "companyName", label: "Company name", autoComplete: "organization" },
  { name: "fullName", label: "Your name", autoComplete: "name" },
  { name: "branchName", label: "First branch name", hint: "e.g. Deira" },
  { name: "branchCode", label: "Branch code", hint: "Short code used in links, e.g. DXB-01" },
  { name: "email", label: "Email", type: "email", autoComplete: "email" },
  { name: "password", label: "Password", type: "password", autoComplete: "new-password", hint: "At least 8 characters" },
];

type Turnstile = { render: (el: HTMLElement, opts: { sitekey: string; callback: (t: string) => void; "expired-callback": () => void }) => void };

export function SignupForm({ captchaSiteKey }: { captchaSiteKey?: string }) {
  const [error, setError] = useState<string | null>(null);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const captchaBox = useRef<HTMLDivElement>(null);
  const [checkEmail, setCheckEmail] = useState(false);
  const form = useForm<SignupInput>({
    resolver: zodResolver(signupInput),
    defaultValues: { companyName: "", fullName: "", branchName: "", branchCode: "", email: "", password: "" },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    let result: Awaited<ReturnType<typeof signUp>>;
    try {
      result = await signUp(values, captcha ?? undefined);
    } catch {
      return setError("Connection problem. Please try again.");
    }
    if (result && "error" in result) setError(result.error);
    else if (result && "checkEmail" in result) setCheckEmail(true);
  });

  if (checkEmail) {
    return (
      <p role="status" className="text-sm">
        Check your email and click the link to confirm it. Your company is set up as soon as you confirm.
      </p>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {FIELDS.map((f) => (
        <div key={f.name} className="flex flex-col gap-1.5">
          <Label htmlFor={f.name}>{f.label}</Label>
          <Input
            id={f.name}
            type={f.type ?? "text"}
            autoComplete={f.autoComplete}
            aria-invalid={!!errors[f.name]}
            aria-describedby={[f.hint && `${f.name}-hint`, errors[f.name] && `${f.name}-error`].filter(Boolean).join(" ") || undefined}
            {...form.register(f.name)}
          />
          {f.hint && (
            <p id={`${f.name}-hint`} className="text-xs text-muted-foreground">
              {f.hint}
            </p>
          )}
          {errors[f.name] && (
            <p id={`${f.name}-error`} className="text-sm text-destructive">
              {errors[f.name]?.message}
            </p>
          )}
        </div>
      ))}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {captchaSiteKey && (
        <>
          <Script
            src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
            onLoad={() => {
              const t = (window as unknown as { turnstile?: Turnstile }).turnstile;
              if (t && captchaBox.current) {
                t.render(captchaBox.current, { sitekey: captchaSiteKey, callback: setCaptcha, "expired-callback": () => setCaptcha(null) });
              }
            }}
          />
          <div ref={captchaBox} aria-label="Security check" />
        </>
      )}
      <Button type="submit" disabled={isSubmitting || (!!captchaSiteKey && !captcha)}>
        {isSubmitting ? "Creating your company…" : "Create company"}
      </Button>
    </form>
  );
}
