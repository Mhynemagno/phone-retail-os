import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { ACTIONS, describeChange } from "@/domains/audit/format";
import { getSessionContext } from "@/domains/org/session";
import { parseFilters, dubaiToday } from "@/domains/reporting/report";
import { ReportTable } from "@/domains/reporting/report-table";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/format";

type SearchParams = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const input = "h-8 rounded-md border bg-background px-2";

async function Audit({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [ctx, sp] = await Promise.all([getSessionContext(), searchParams]);
  // The audit log covers the whole company, so it's for all-branch roles with audit access (see audit_logs RLS).
  if (!ctx?.permissions.includes("audit.view") || ctx.role?.scope !== "ALL") notFound();
  const today = dubaiToday();
  const parsed = parseFilters({ from: sp.from, to: sp.to }, today);
  const action = one(sp.action);
  const actor = one(sp.actor);
  const supabase = await createClient();
  const [peopleRes, branchesRes] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email").order("full_name"),
    supabase.rpc("company_branches"),
  ]);
  const people = peopleRes.data ?? [];
  const branchNames = new Map((branchesRes.data ?? []).map((b) => [b.id, b.name])); // e.g. a transfer's from/to
  const name = new Map(people.map((p) => [p.id, p.full_name || p.email || ""]));

  let query = supabase
    .from("audit_logs")
    .select("id, created_at, actor_id, action, reason, before, after")
    .gte("created_at", `${parsed.filters.from}T00:00:00+04:00`)
    .lt("created_at", new Date(Date.parse(`${parsed.filters.to}T00:00:00+04:00`) + 86_400_000).toISOString())
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(500);
  if (action in ACTIONS) query = query.eq("action", action);
  if (people.some((p) => p.id === actor)) query = query.eq("actor_id", actor);
  const rows = (await query).data ?? [];
  const who = (r: (typeof rows)[number]) =>
    r.actor_id ? (name.get(r.actor_id) ?? (r.action.startsWith("platform_") ? "Mobile Retail OS (platform)" : "Former or other user")) : "System";

  return (
    <>
      <form method="get" aria-label="Audit filters" className="flex flex-wrap items-end gap-3 rounded-lg border p-3 text-sm">
        <label className="flex flex-col gap-1">
          From
          <input type="date" name="from" defaultValue={parsed.filters.from} className={input} />
        </label>
        <label className="flex flex-col gap-1">
          To
          <input type="date" name="to" defaultValue={parsed.filters.to} className={input} />
        </label>
        <label className="flex flex-col gap-1">
          What
          <select name="action" defaultValue={action} className={input}>
            <option value="">Everything</option>
            {Object.entries(ACTIONS)
              .sort((a, b) => a[1].localeCompare(b[1]))
              .map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          Who
          <select name="actor" defaultValue={actor} className={input}>
            <option value="">Everyone</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.full_name || p.email}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" size="sm">
          Apply
        </Button>
      </form>
      {!parsed.ok && (
        <p role="alert" className="text-sm text-destructive">
          {parsed.error}
        </p>
      )}
      <ReportTable
        title="Audit log"
        period={`${parsed.filters.from}_to_${parsed.filters.to}`}
        empty="Nothing recorded for these filters."
        cols={[{ label: "When" }, { label: "Who" }, { label: "What" }, { label: "Details" }, { label: "Reason" }]}
        rows={rows.map((r) => [formatDateTime(r.created_at), who(r), ACTIONS[r.action] ?? r.action, describeChange(r.before, r.after, branchNames), r.reason ?? ""])}
      />
      {rows.length === 500 && <p className="text-sm text-muted-foreground">Showing the newest 500. Narrow the dates to see older entries.</p>}
    </>
  );
}

export default function AuditPage({ searchParams }: PageProps<"/settings/audit">) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Audit log</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Audit searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
