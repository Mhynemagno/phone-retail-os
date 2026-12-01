import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { AssistantQuery } from "./form";
import { rankCandidates, type Candidate, type Ranked } from "./scoring";
import { parseSpecs } from "./specs";

const ALTERNATIVE_MARGIN = 1.2; // "slightly over budget": up to 20% more

async function candidates(branchId: string, q: AssistantQuery, maxPrice: number): Promise<Candidate[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("assistant_candidates", {
    p_branch_id: branchId,
    p_max_price: maxPrice,
    p_brand_ids: q.brandIds.length ? q.brandIds : (null as unknown as string[]),
    p_min_storage_gb: q.minStorageGb as number,
    p_min_ram_gb: null as unknown as number,
    p_require_5g: q.need5g || (null as unknown as boolean),
    p_require_nfc: q.needNfc || (null as unknown as boolean),
  });
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    variantId: r.variant_id,
    sku: r.sku,
    brand: r.brand,
    model: r.model,
    ramGb: r.ram_gb,
    storageGb: r.storage_gb,
    color: r.color,
    price: Number(r.price),
    available: r.available,
    specs: parseSpecs(r.specs),
    specSource: r.spec_source,
    specVerifiedAt: r.spec_verified_at,
  }));
}

export async function searchAssistant(branchId: string, q: AssistantQuery): Promise<{ matches: Ranked[]; alternatives: Ranked[] }> {
  const matches = rankCandidates(await candidates(branchId, q, q.budget), q.usage, q.budget);
  if (matches.length >= 3) return { matches, alternatives: [] };
  const wider = await candidates(branchId, q, Math.min(q.budget * ALTERNATIVE_MARGIN, 1_000_000));
  // Over-budget phones are scored without the "value" criterion (they don't fit the budget).
  const alternatives = rankCandidates(wider.filter((c) => c.price > q.budget), q.usage);
  return { matches, alternatives };
}

/** Phones in stock at this branch with these ids (for comparison). Uses the same grounded query. */
export async function getComparable(branchId: string, ids: string[]): Promise<Candidate[]> {
  const all = await candidates(
    branchId,
    { budget: 1_000_000, usage: "everyday", brandIds: [], minStorageGb: null, need5g: false, needNfc: false },
    1_000_000,
  );
  return ids.flatMap((id) => all.find((c) => c.variantId === id) ?? []);
}

export async function listBrands(): Promise<Array<{ id: string; name: string }>> {
  const supabase = await createClient();
  const { data } = await supabase.from("brands").select("id, name").order("name");
  return data ?? [];
}
