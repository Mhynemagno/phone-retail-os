import { USAGES, type Usage } from "./profiles";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AssistantQuery = {
  budget: number;
  usage: Usage;
  brandIds: string[];
  minStorageGb: number | null;
  need5g: boolean;
  needNfc: boolean;
};

export type ParsedQuery = { status: "idle" } | { status: "error"; error: string } | { status: "ok"; query: AssistantQuery };

/** Read the assistant's GET form. `all` carries repeated params (brand=…&brand=…). */
export function parseAssistantQuery(params: Record<string, string | string[] | undefined>, all?: URLSearchParams): ParsedQuery {
  const first = (k: string) => {
    const v = params[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const raw = first("budget");
  if (raw === undefined) return { status: "idle" };
  const budget = Math.round(Number(raw) * 100) / 100; // fils precision, checked after rounding
  if (raw.trim() === "" || !Number.isFinite(budget) || budget <= 0) {
    return { status: "error", error: "Enter a budget in AED (a number above 0)." };
  }
  if (budget > 1_000_000) return { status: "error", error: "Enter a budget up to the maximum of AED 1,000,000." };
  const usage = (USAGES as readonly string[]).includes(first("usage") ?? "") ? (first("usage") as Usage) : "everyday";
  const brand = all ? all.getAll("brand") : params.brand === undefined ? [] : [params.brand].flat();
  const storage = Number(first("storage"));
  return {
    status: "ok",
    query: {
      budget,
      usage,
      brandIds: brand.filter((id) => UUID.test(id)),
      minStorageGb: [64, 128, 256, 512].includes(storage) ? storage : null,
      need5g: first("need5g") === "on",
      needNfc: first("neednfc") === "on",
    },
  };
}
