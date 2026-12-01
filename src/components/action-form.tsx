"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

type Result = { ok: true; id?: string } | { ok: false; error: string };

/** A small form that runs a server action, shows its outcome and refreshes the page on success. */
export function ActionForm({ label, submit, children, onDone, className, resetOnSuccess = false }: {
  label: string;
  submit: (form: FormData) => Promise<Result>;
  children: ReactNode;
  onDone?: (r: Result & { ok: true }) => void;
  className?: string;
  /** Clear the fields after a successful save (forms that create something new). */
  resetOnSuccess?: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function action(form: FormData, el: HTMLFormElement) {
    setBusy(true);
    setMessage(null);
    try {
      const r = await submit(form);
      if (!r.ok) return setMessage({ ok: false, text: r.error });
      setMessage({ ok: true, text: "Saved." });
      if (resetOnSuccess) el.reset();
      if (onDone) onDone(r);
      else router.refresh();
    } catch {
      setMessage({ ok: false, text: "Connection problem. Please try again." });
    } finally {
      setBusy(false);
    }
  }
  return (
    // onSubmit (not action=) so a failed save keeps what the person typed; React resets action forms either way.
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void action(new FormData(e.currentTarget), e.currentTarget);
      }}
      aria-label={label} className={className ?? "flex flex-wrap items-end gap-2 text-sm"}>
      {children}
      <Button type="submit" size="sm" disabled={busy}>
        Save
      </Button>
      {message && (
        <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"}>
          {message.text}
        </p>
      )}
    </form>
  );
}

