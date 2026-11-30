"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type { Branch } from "../session";
import { assignStaffAction, inviteStaffAction } from "./actions";
import type { RoleOption } from "./assignable";

const SCOPE_HINT = { SINGLE: "one branch", MULTIPLE: "several branches", ALL: "all branches" } as const;

type Values = { fullName: string; email: string; roleId: string | null; branchIds: string[]; isActive: boolean };

type Props =
  | { mode: "invite"; roles: RoleOption[]; branches: Branch[] }
  | { mode: "edit"; userId: string; initial: Values; roles: RoleOption[]; branches: Branch[] };

export function StaffForm(props: Props) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Values>({
    defaultValues:
      props.mode === "edit" ? props.initial : { fullName: "", email: "", roleId: null, branchIds: [], isActive: true },
  });
  const { isSubmitting } = form.formState;
  const roleId = useWatch({ control: form.control, name: "roleId" });
  const scope = props.roles.find((r) => r.id === roleId)?.scope;

  const onSubmit = form.handleSubmit(async (v) => {
    setError(null);
    // Shape the branch list to the role's scope (the database re-checks this).
    const branchIds = scope === "ALL" ? [] : scope === "SINGLE" ? v.branchIds.slice(0, 1) : v.branchIds;
    const result =
      props.mode === "invite"
        ? await inviteStaffAction({ fullName: v.fullName, email: v.email, roleId: v.roleId ?? "", branchIds })
        : await assignStaffAction(props.userId, { roleId: v.roleId, branchIds, isActive: v.isActive });
    if (!result.ok) return setError(result.error);
    router.push("/settings/staff");
    router.refresh();
  });

  return (
    <form onSubmit={onSubmit} className="flex max-w-xl flex-col gap-6" noValidate>
      {props.mode === "invite" && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="fullName">Full name</Label>
            <Input id="fullName" autoComplete="off" {...form.register("fullName")} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" autoComplete="off" {...form.register("email")} />
          </div>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">Role</p>
        {props.roles.length === 0 ? (
          <p className="text-sm text-muted-foreground">There are no roles you can assign.</p>
        ) : (
          <Controller
            control={form.control}
            name="roleId"
            render={({ field }) => (
              <RadioGroup
                value={field.value ?? ""}
                onValueChange={(v) => {
                  field.onChange(v);
                  form.setValue("branchIds", []);
                }}
                className="flex flex-col gap-2"
              >
                {props.roles.map((r) => (
                  <label key={r.id} className="flex items-center gap-2 text-sm">
                    <RadioGroupItem value={r.id} />
                    <span>{r.name}</span>
                    <span className="text-xs text-muted-foreground">· {SCOPE_HINT[r.scope]}</span>
                  </label>
                ))}
              </RadioGroup>
            )}
          />
        )}
      </div>

      {scope && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">Branches</p>
          {scope === "ALL" ? (
            <p className="text-sm text-muted-foreground">This role works in every branch.</p>
          ) : (
            <Controller
              control={form.control}
              name="branchIds"
              render={({ field }) =>
                scope === "SINGLE" ? (
                  <RadioGroup
                    value={field.value[0] ?? ""}
                    onValueChange={(v) => field.onChange([v])}
                    className="flex flex-col gap-2"
                  >
                    {props.branches.map((b) => (
                      <label key={b.id} className="flex items-center gap-2 text-sm">
                        <RadioGroupItem value={b.id} />
                        <span>{b.name}</span>
                      </label>
                    ))}
                  </RadioGroup>
                ) : (
                  <div className="flex flex-col gap-2">
                    {props.branches.map((b) => (
                      <label key={b.id} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={field.value.includes(b.id)}
                          onCheckedChange={(checked) =>
                            field.onChange(checked ? [...field.value, b.id] : field.value.filter((id) => id !== b.id))
                          }
                        />
                        <span>{b.name}</span>
                      </label>
                    ))}
                  </div>
                )
              }
            />
          )}
        </div>
      )}

      {props.mode === "edit" && (
        <Controller
          control={form.control}
          name="isActive"
          render={({ field }) => (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(Boolean(c))} />
              <span>Active (can sign in and work)</span>
            </label>
          )}
        />
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving…" : props.mode === "invite" ? "Send invite" : "Save"}
        </Button>
      </div>
    </form>
  );
}
