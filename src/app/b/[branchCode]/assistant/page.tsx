import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { AssistantForm } from "@/domains/assistant/assistant-form";
import { parseAssistantQuery } from "@/domains/assistant/form";
import { PROFILES } from "@/domains/assistant/profiles";
import { listBrands, searchAssistant } from "@/domains/assistant/queries";
import { ResultCard } from "@/domains/assistant/result-card";
import { requireBranchPermission } from "@/domains/org/session";

type SearchParams = Record<string, string | string[] | undefined>;

function toUrlParams(sp: SearchParams) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) for (const x of [v].flat()) if (x !== undefined) p.append(k, x);
  return p;
}

async function Assistant({ params, searchParams }: { params: Promise<{ branchCode: string }>; searchParams: Promise<SearchParams> }) {
  const [{ branchCode }, sp] = await Promise.all([params, searchParams]);
  const { branch } = await requireBranchPermission(branchCode, "assistant.use");
  const parsed = parseAssistantQuery(sp, toUrlParams(sp));
  const [brands, results] = await Promise.all([
    listBrands(),
    parsed.status === "ok" ? searchAssistant(branch.id, parsed.query) : Promise.resolve(null),
  ]);
  const query = parsed.status === "ok" ? parsed.query : undefined;
  const rawBudget = typeof sp.budget === "string" ? sp.budget : undefined;

  return (
    <>
      <AssistantForm defaults={{ ...query, rawBudget }} brands={brands} />
      {parsed.status === "error" && (
        <p role="alert" className="text-sm text-destructive">
          {parsed.error}
        </p>
      )}
      {query && results && (
        <form method="get" action={`/b/${encodeURIComponent(branch.code)}/compare`} className="flex flex-col gap-4">
          <input type="hidden" name="usage" value={query.usage} />
          <input type="hidden" name="budget" value={query.budget} />
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h2 className="text-lg font-semibold">
              {results.matches.length
                ? `${results.matches.length} ${results.matches.length === 1 ? "phone" : "phones"} in stock for AED ${query.budget.toLocaleString("en-US")} · ${PROFILES[query.usage].label}`
                : `No phones in stock at ${branch.name} fit AED ${query.budget.toLocaleString("en-US")}${
                    query.brandIds.length || query.minStorageGb || query.need5g || query.needNfc ? " with these preferences" : ""
                  }.`}
            </h2>
            {results.matches.length + results.alternatives.length >= 2 && (
              <Button type="submit" variant="outline">
                Compare selected
              </Button>
            )}
          </div>
          {results.matches.length > 0 && (
            <ul aria-label="Recommendations" className="flex flex-col gap-3">
              {results.matches.map((p, i) => (
                <li key={p.variantId}>
                  <ResultCard phone={p} rank={i + 1} />
                </li>
              ))}
            </ul>
          )}
          {results.alternatives.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className="font-semibold">Slightly over budget (up to 20% more)</h2>
              <ul aria-label="Over budget alternatives" className="flex flex-col gap-3">
                {results.alternatives.map((p) => (
                  <li key={p.variantId}>
                    <ResultCard phone={p} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </form>
      )}
      {query && (
        <p className="text-xs text-muted-foreground">
          Ranked from verified specs only; anything &ldquo;Not verified&rdquo; is never counted against a phone. Camera quality isn&apos;t
          judged by megapixels or independently verified, and battery capacity (mAh) isn&apos;t a measured battery life.
        </p>
      )}
    </>
  );
}

export default function AssistantPage({ params, searchParams }: PageProps<"/b/[branchCode]/assistant">) {
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold">Sales assistant</h1>
        <p className="text-sm text-muted-foreground">Phones in stock at this branch that fit the customer&apos;s budget and needs.</p>
      </div>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <Assistant params={params} searchParams={searchParams as Promise<SearchParams>} />
      </Suspense>
    </div>
  );
}
