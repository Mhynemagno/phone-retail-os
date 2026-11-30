import { Check } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { compareVariants } from "@/domains/assistant/compare";
import { PROFILES, USAGES, type Usage } from "@/domains/assistant/profiles";
import { getComparable } from "@/domains/assistant/queries";
import { requireBranchPermission } from "@/domains/org/session";

type SearchParams = Record<string, string | string[] | undefined>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Compare({ params, searchParams }: { params: Promise<{ branchCode: string }>; searchParams: Promise<SearchParams> }) {
  const [{ branchCode }, sp] = await Promise.all([params, searchParams]);
  const { branch } = await requireBranchPermission(branchCode, "assistant.use");
  const ids = [...new Set([sp.ids].flat().filter((x): x is string => typeof x === "string" && UUID.test(x)))].slice(0, 3);
  const usage: Usage = (USAGES as readonly string[]).includes(String(sp.usage)) ? (sp.usage as Usage) : "everyday";
  const budgetNum = Number(sp.budget);
  const budget = Number.isFinite(budgetNum) && budgetNum > 0 && budgetNum <= 1_000_000 ? budgetNum : undefined;
  // Only phones in stock and sellable at this branch are loaded; other ids are ignored.
  const items = await getComparable(branch.id, ids);
  const back = `/b/${encodeURIComponent(branch.code)}/assistant${budget ? `?budget=${budget}&usage=${usage}` : ""}`;

  if (items.length < 2) {
    return (
      <div className="flex flex-col gap-2">
        <p>Choose 2 or 3 phones to compare.</p>
        <Link href={back} className="text-sm underline underline-offset-4">
          Back to the sales assistant
        </Link>
      </div>
    );
  }

  const { rows, phones, verdict } = compareVariants(items, usage, budget);
  const name = (i: number) => `${items[i].brand} ${items[i].model}`;

  return (
    <>
      <p className="text-sm text-muted-foreground">
        For <strong>{PROFILES[usage].label.toLowerCase()}</strong>
        {budget && ` · budget AED ${budget.toLocaleString("en-US")}`} ·{" "}
        <Link href={back} className="underline underline-offset-4">
          change
        </Link>
      </p>
      <section aria-label="Verdict" className="rounded-lg border bg-muted/40 p-4">
        <p className="font-medium">{verdict}</p>
      </section>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-40">
                <span className="sr-only">Specification</span>
              </TableHead>
              {items.map((c, i) => (
                <TableHead key={c.variantId}>
                  {name(i)}
                  <span className="block text-xs font-normal text-muted-foreground">
                    {[c.ramGb && c.storageGb ? `${c.ramGb}/${c.storageGb} GB` : null, c.color].filter(Boolean).join(" · ")}
                  </span>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.label}>
                <TableHead scope="row" className="font-medium">
                  {r.label}
                </TableHead>
                {r.values.map((v, i) => (
                  <TableCell key={i} className={v === "Not verified" ? "text-muted-foreground italic" : r.best === i ? "font-semibold" : ""}>
                    {v}
                    {r.best === i && (
                      <>
                        <Check aria-hidden className="ml-1 inline size-4 text-emerald-600" />
                        <span className="sr-only"> (better)</span>
                      </>
                    )}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {phones.map((p, i) => (
          <section key={p.variantId} aria-label={`${name(i)} strengths and weaknesses`} className="rounded-lg border p-4 text-sm">
            <h2 className="mb-2 font-semibold">{name(i)}</h2>
            <p className="font-medium">Stronger on</p>
            <ul className="mb-2 list-disc pl-5">{p.strengths.length ? p.strengths.map((s) => <li key={s}>{s}</li>) : <li>Nothing clearly stronger</li>}</ul>
            <p className="font-medium">Weaker on</p>
            <ul className="list-disc pl-5 text-muted-foreground">
              {p.weaknesses.length ? p.weaknesses.map((s) => <li key={s}>{s}</li>) : <li>Nothing clearly weaker</li>}
            </ul>
          </section>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Compared using verified specs only. &ldquo;Not verified&rdquo; values are never counted for or against a phone. Camera quality
        isn&apos;t judged by megapixels.
      </p>
    </>
  );
}

export default function ComparePage({ params, searchParams }: PageProps<"/b/[branchCode]/compare">) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Compare phones</h1>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Compare params={params} searchParams={searchParams as Promise<SearchParams>} />
      </Suspense>
    </div>
  );
}
