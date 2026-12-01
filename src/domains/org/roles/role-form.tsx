"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type { PermissionInfo } from "../admin";
import { PERMISSION_GROUPS, type Permission } from "../permissions";
import type { BranchScope } from "../session";
import { scopeRank } from "../staff/assignable";
import { deleteRoleAction, saveRoleAction } from "./actions";
import { roleInput, type RoleInput } from "./schema";

const SCOPES: Array<{ value: BranchScope; label: string; hint: string }> = [
  { value: "SINGLE", label: "One branch", hint: "Works in exactly one branch" },
  { value: "MULTIPLE", label: "Several branches", hint: "Assigned to chosen branches" },
  { value: "ALL", label: "All branches", hint: "Every branch in the company" },
];

type Props = {
  roleId: string | null;
  initial: RoleInput;
  permissions: PermissionInfo[];
  me: { permissions: readonly Permission[]; scope: BranchScope; maxDiscountPct: number };
  readOnly: boolean;
  canDelete: boolean;
};

export function RoleForm({ roleId, initial, permissions, me, readOnly, canDelete }: Props) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<RoleInput>({ resolver: zodResolver(roleInput), defaultValues: initial });
  const { errors, isSubmitting } = form.formState;
  const info = new Map(permissions.map((p) => [p.key, p]));
  const mine = new Set(me.permissions);

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    const result = await saveRoleAction(roleId, values);
    if (!result.ok) return setError(result.error);
    router.push("/settings/roles");
    router.refresh();
  });

  async function onDelete() {
    if (!roleId || !confirm("Delete this role? This can't be undone.")) return;
    const result = await deleteRoleAction(roleId);
    if (!result.ok) return setError(result.error);
    router.push("/settings/roles");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex max-w-2xl flex-col gap-6" noValidate>
      <fieldset disabled={readOnly} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="name">Name</Label>
          <Input id="name" disabled={readOnly} aria-invalid={!!errors.name} {...form.register("name")} />
          {errors.name && <p className="text-sm text-destructive">{errors.name.message}</p>}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="description">Description</Label>
          <Input id="description" disabled={readOnly} {...form.register("description")} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="maxDiscountPct">Max discount (%)</Label>
          <Input
            id="maxDiscountPct"
            type="number"
            min={0}
            max={me.maxDiscountPct}
            step="0.5"
            className="w-32"
            disabled={readOnly}
            aria-invalid={!!errors.maxDiscountPct}
            {...form.register("maxDiscountPct", { valueAsNumber: true })}
          />
          <p className="text-xs text-muted-foreground">You can allow up to {me.maxDiscountPct}%.</p>
          {errors.maxDiscountPct && <p className="text-sm text-destructive">{errors.maxDiscountPct.message}</p>}
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">Branch access</p>
          <Controller
            control={form.control}
            name="branchScope"
            render={({ field }) => (
              <RadioGroup value={field.value} onValueChange={(v) => field.onChange(v)} className="flex flex-col gap-2">
                {SCOPES.map((s) => (
                  <label key={s.value} className="flex items-center gap-2 text-sm">
                    <RadioGroupItem value={s.value} disabled={readOnly || scopeRank(s.value) > scopeRank(me.scope)} />
                    <span>{s.label}</span>
                    <span className="text-xs text-muted-foreground">· {s.hint}</span>
                  </label>
                ))}
              </RadioGroup>
            )}
          />
        </div>

        <div className="flex flex-col gap-3">
          <p className="text-sm font-medium">Permissions</p>
          <Controller
            control={form.control}
            name="permissions"
            render={({ field }) => (
              <div className="grid gap-4 sm:grid-cols-2">
                {PERMISSION_GROUPS.map((group) => (
                  <div key={group.module} className="flex flex-col gap-2 rounded-lg border p-3">
                    <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{group.module}</p>
                    {group.keys.map((key) => {
                      const p = info.get(key);
                      const allowed = mine.has(key);
                      return (
                        <label
                          key={key}
                          className="flex items-start gap-2 text-sm"
                          title={allowed ? p?.description : "You don't have this permission"}
                        >
                          <Checkbox
                            className="mt-0.5"
                            checked={field.value.includes(key)}
                            disabled={readOnly || !allowed}
                            onCheckedChange={(checked) =>
                              field.onChange(checked ? [...field.value, key] : field.value.filter((k) => k !== key))
                            }
                          />
                          <span className="flex flex-wrap items-center gap-1.5">
                            {p?.label ?? key}
                            {p?.isSensitive && <Badge variant="outline">Sensitive</Badge>}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
          />
        </div>
      </fieldset>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!readOnly && (
        <div className="flex gap-2">
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Saving…" : "Save role"}
          </Button>
          {canDelete && (
            <Button type="button" variant="destructive" onClick={onDelete}>
              Delete role
            </Button>
          )}
        </div>
      )}
    </form>
  );
}
