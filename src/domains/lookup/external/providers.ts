// Outside IMEI databases (plan 2026-12-01-imei-lookup). Only the TAC (first 8 digits: the model, not the phone) is
// ever sent, and results are never stored (the providers' terms forbid it): they only become an on-screen suggestion.

export type ModelGuess = { brand: string; model: string; source: string };
export type Provider = { name: string; lookup(tac: string, signal: AbortSignal): Promise<ModelGuess | null> };

function assertTac(tac: string) {
  if (!/^\d{8}$/.test(tac)) throw new Error("Only an 8-digit TAC may be sent");
}

async function json(res: Response): Promise<Record<string, unknown> | null> {
  if (res.status === 404) return null; // the provider doesn't know this model
  if (!res.ok) throw new Error(`IMEI lookup failed: HTTP ${res.status}`);
  return (await res.json()) as Record<string, unknown>;
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** HiCellTek: POST /api/v1/tac/lookup, X-Api-Key, {"query": tac}. */
export function hicelltek(apiKey: string, baseUrl = "https://imei.hicelltek.com"): Provider {
  return {
    name: "HiCellTek",
    async lookup(tac, signal) {
      assertTac(tac);
      const body = await json(
        await fetch(`${baseUrl}/api/v1/tac/lookup`, {
          method: "POST",
          headers: { "X-Api-Key": apiKey, "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ query: tac }),
          signal,
          cache: "no-store",
        }),
      );
      if (!body || body.found === false) return null;
      const brand = text((body.brand as { name?: unknown } | undefined)?.name);
      const model = text(body.marketing_name) ?? text(body.model);
      return brand && model ? { brand, model, source: "HiCellTek" } : null;
    },
  };
}

/** IMEI Check Pro: GET /api/tac/{tac}, X-API-Key; object.model is the marketing name. */
export function imeicheckpro(apiKey: string, baseUrl = "https://api.imeicheckpro.com"): Provider {
  return {
    name: "IMEI Check Pro",
    async lookup(tac, signal) {
      assertTac(tac);
      const body = await json(
        await fetch(`${baseUrl}/api/tac/${tac}`, { headers: { "X-API-Key": apiKey, Accept: "application/json" }, signal, cache: "no-store" }),
      );
      const obj = body?.object as { brand?: unknown; model?: unknown; name?: unknown } | undefined;
      if (!body || body.success === false || !obj) return null;
      const brand = text(obj.brand);
      const model = text(obj.model) ?? text(obj.name);
      return brand && model ? { brand, model, source: "IMEI Check Pro" } : null;
    },
  };
}

/** The configured provider, or null when the feature is off (no provider or no key). */
export function providerFromEnv(env: Record<string, string | undefined>): Provider | null {
  const key = env.IMEI_LOOKUP_API_KEY?.trim();
  if (!key) return null;
  const base = env.IMEI_LOOKUP_BASE_URL?.trim() || undefined;
  if (env.IMEI_LOOKUP_PROVIDER === "hicelltek") return hicelltek(key, base);
  if (env.IMEI_LOOKUP_PROVIDER === "imeicheckpro") return imeicheckpro(key, base);
  return null;
}
