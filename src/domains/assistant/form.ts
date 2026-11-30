import { USAGES, type Usage } from "./profiles";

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
  const budget = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(budget) || budget <= 0 || budget > 1_000_000) {
    return { status: "error", error: "Enter a budget in AED (a number above 0)." };
  }
  const usage = (USAGES as readonly string[]).includes(first("usage") ?? "") ? (first("usage") as Usage) : "everyday";
  const brand = all ? all.getAll("brand") : params.brand === undefined ? [] : [params.brand].flat();
  const storage = Number(first("storage"));
  return {
    status: "ok",
    query: {
      budget: Math.round(budget * 100) / 100,
      usage,
      brandIds: brand.filter(Boolean),
      minStorageGb: [64, 128, 256, 512].includes(storage) ? storage : null,
      need5g: first("need5g") === "on",
      needNfc: first("neednfc") === "on",
    },
  };
}
