import { CRITERIA, PROFILES, type Criterion, type Usage } from "./profiles";
import type { Specs } from "./specs";

export type Candidate = {
  variantId: string;
  sku: string;
  brand: string;
  model: string;
  ramGb: number | null;
  storageGb: number | null;
  color: string | null;
  price: number;
  available: number;
  specs: Specs;
  specSource: string | null;
  specVerifiedAt: string | null;
};

export type Ranked = Candidate & {
  score: number;
  reasons: string[];
  tradeOffs: string[];
  unknown: string[];
  limitedData: boolean;
};

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const num = (n: number) => n.toLocaleString("en-US");
const TIER = { entry: 0.25, mid: 0.5, upper_mid: 0.75, flagship: 1 } as const;
const TIER_LABEL = { entry: "Entry-level", mid: "Mid-range", upper_mid: "Upper mid-range", flagship: "Flagship" } as const;

type Rule = {
  label: string;
  /** 0..1, or undefined when the inputs aren't verified (then the criterion is left out, never counted against). */
  value: (c: Candidate, budget?: number) => number | undefined;
  strength: (c: Candidate, budget?: number) => string;
  weakness: (c: Candidate, budget?: number) => string;
};

// Camera: megapixels are never used as quality (blueprint §7); only stabilisation and video capability.
export const RULES: Record<Criterion, Rule> = {
  performance: {
    label: "Performance",
    value: (c) => (c.specs.performance_tier ? TIER[c.specs.performance_tier] : undefined),
    strength: (c) => `${TIER_LABEL[c.specs.performance_tier!]} performance${c.specs.chipset ? ` (${c.specs.chipset})` : ""}`,
    weakness: (c) => `${TIER_LABEL[c.specs.performance_tier!]} chipset: fine for everyday apps, not for heavy games`,
  },
  ram: {
    label: "RAM",
    value: (c) => (c.ramGb ? clamp(c.ramGb / 12) : undefined),
    strength: (c) => `${c.ramGb} GB RAM for smooth multitasking`,
    weakness: (c) => `Only ${c.ramGb} GB RAM`,
  },
  battery: {
    label: "Battery capacity",
    value: (c) => (c.specs.battery_mah ? clamp((c.specs.battery_mah - 3000) / 3000) : undefined),
    strength: (c) => `Large ${num(c.specs.battery_mah!)} mAh battery capacity`,
    weakness: (c) => `Smaller ${num(c.specs.battery_mah!)} mAh battery capacity`,
  },
  refresh: {
    label: "Screen refresh rate",
    value: (c) => (c.specs.refresh_hz ? clamp((c.specs.refresh_hz - 60) / 60) : undefined),
    strength: (c) => `${c.specs.refresh_hz} Hz screen for smoother scrolling and games`,
    weakness: (c) => `Standard ${c.specs.refresh_hz} Hz screen`,
  },
  display_size: {
    label: "Screen size",
    value: (c) => (c.specs.display_inches ? clamp((c.specs.display_inches - 6.0) / 0.9) : undefined),
    strength: (c) => `Big ${c.specs.display_inches}" screen`,
    weakness: (c) => `Compact ${c.specs.display_inches}" screen`,
  },
  display_quality: {
    label: "Screen type",
    value: (c) => (c.specs.panel ? (c.specs.panel === "OLED" ? 1 : 0.5) : undefined),
    strength: () => "OLED screen with deep blacks and strong contrast",
    weakness: () => "LCD screen (less contrast than OLED)",
  },
  camera: {
    label: "Camera features",
    value: (c) => partial([[c.specs.has_ois, 0.5], [c.specs.video_max === undefined ? undefined : c.specs.video_max === "4K", 0.5]]),
    strength: (c) =>
      `${[c.specs.has_ois && "Optical image stabilisation", c.specs.video_max === "4K" && "4K video"].filter(Boolean).join(" and ")} (${CAMERA_CAVEAT})`,
    weakness: (c) =>
      `${[c.specs.has_ois === false && "No optical stabilisation", c.specs.video_max === "1080p" && "no 4K video"].filter(Boolean).join(", ")} (${CAMERA_CAVEAT})`,
  },
  storage: {
    label: "Storage",
    value: (c) => (c.storageGb ? clamp(c.storageGb / 256) : undefined),
    strength: (c) => `${c.storageGb} GB storage`,
    weakness: (c) => `Only ${c.storageGb} GB storage`,
  },
  connectivity: {
    label: "5G / NFC",
    value: (c) => partial([[c.specs.network_5g, 0.6], [c.specs.nfc, 0.4]]),
    strength: (c) => [c.specs.network_5g && "5G", c.specs.nfc && "NFC for tap-to-pay"].filter(Boolean).join(" and "),
    weakness: (c) => [c.specs.network_5g === false && "No 5G", c.specs.nfc === false && "no NFC for tap-to-pay"].filter(Boolean).join(", "),
  },
  software: {
    label: "Software updates",
    value: (c) => (c.specs.update_years !== undefined ? clamp(c.specs.update_years / 7) : undefined),
    strength: (c) => `${c.specs.update_years} years of updates promised`,
    weakness: (c) => `Only ${c.specs.update_years} years of updates promised`,
  },
  value: {
    label: "Value for budget",
    value: (c, budget) => (budget ? clamp(1 - c.price / budget) : undefined),
    strength: (c, budget) => `AED ${num(Math.round(budget! - c.price))} under budget`,
    weakness: () => "Uses most of the budget",
  },
};

const CAMERA_CAVEAT = "camera quality not independently verified";

/** Score a criterion made of several yes/no parts from the known parts only (unknown parts never count as "no"). */
function partial(parts: Array<[boolean | undefined, number]>): number | undefined {
  const known = parts.filter(([v]) => v !== undefined);
  if (known.length === 0) return undefined;
  return known.reduce((n, [v, w]) => n + (v ? w : 0), 0) / known.reduce((n, [, w]) => n + w, 0);
}

const STRONG = 0.6;
const WEAK = 0.35;

/** Score one phone for a usage. Unknown criteria are dropped and the remaining weights re-normalized. */
export function scorePhone(c: Candidate, usage: Usage, budget?: number) {
  const weights = PROFILES[usage].weights;
  let total = 0;
  let known = 0;
  let sum = 0;
  const parts: Array<{ criterion: Criterion; weight: number; value: number }> = [];
  const unknown: string[] = [];
  for (const criterion of CRITERIA) {
    const weight = weights[criterion] ?? 0;
    if (weight <= 0) continue;
    total += weight;
    const value = RULES[criterion].value(c, budget);
    if (value === undefined) {
      unknown.push(RULES[criterion].label);
      continue;
    }
    known += weight;
    sum += weight * value;
    parts.push({ criterion, weight, value });
  }
  const score = known > 0 ? Math.round((sum / known) * 100) : 0;
  const reasons = parts
    .filter((p) => p.value >= STRONG)
    .sort((a, b) => b.weight * b.value - a.weight * a.value)
    .slice(0, 3)
    .map((p) => RULES[p.criterion].strength(c, budget));
  const tradeOffs = parts
    .filter((p) => p.value <= WEAK)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 2)
    .map((p) => RULES[p.criterion].weakness(c, budget));
  return { score, reasons, tradeOffs, unknown, limitedData: known < total / 2 };
}

export function rankCandidates(candidates: Candidate[], usage: Usage, budget?: number): Ranked[] {
  return candidates
    .map((c) => ({ ...c, ...scorePhone(c, usage, budget) }))
    // Phones with too little verified data rank after documented ones: re-normalising keeps unknowns from
    // counting against a phone, but must not let one known spec outrank a fully documented phone.
    .sort((a, b) => Number(a.limitedData) - Number(b.limitedData) || b.score - a.score || a.price - b.price || a.sku.localeCompare(b.sku));
}
