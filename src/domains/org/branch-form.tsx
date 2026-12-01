"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createBranchAction } from "./branches-actions";

export function BranchForm({ disabled = false }: { disabled?: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(form: FormData) {
    setBusy(true);
    setError(null);
    try {
      const res = await createBranchAction({ code: String(form.get("code") ?? ""), name: String(form.get("name") ?? "") });
      if (!res.ok) return setError(res.error);
      router.refresh();
    } catch {
      setError("Connection problem. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form action={onSubmit} aria-label="Add a branch" className="flex flex-wrap items-end gap-3 rounded-lg border p-4 text-sm">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="branch-name">Branch name</Label>
        <Input id="branch-name" name="name" maxLength={80} required className="h-8" />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="branch-code">Branch code</Label>
        <Input id="branch-code" name="code" maxLength={20} required placeholder="DXB-03" className="h-8 w-32" />
      </div>
      <Button type="submit" size="sm" disabled={busy || disabled}>
        Add branch
      </Button>
      {error && (
        <p role="alert" className="w-full text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
