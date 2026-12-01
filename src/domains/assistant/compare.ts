import { PROFILES, type Usage } from "./profiles";
import { scorePhone, type Candidate } from "./scoring";

type Row = { label: string; values: string[]; best: number | null };

const NV = "Not verified";
const TIER_RANK = { entry: 1, mid: 2, upper_mid: 3, flagship: 4 } as const;
const yesNo = (b: boolean | undefined) => (b === undefined ? undefined : b ? "Yes" : "No");

type Attr = {
  label: string;
  show: (c: Candidate) => string | undefined;
  /** Higher is better; undefined = not comparable (no "best" marker). */
  rank?: (c: Candidate) => number | undefined;
};

// Megapixels are deliberately absent: they don't measure camera quality (blueprint §7).
const ATTRS: Attr[] = [
  { label: "Price", show: (c) => `AED ${c.price.toLocaleString("en-US")}`, rank: (c) => -c.price },
  { label: "In stock", show: (c) => String(c.available) },
  { label: "Chipset", show: (c) => c.specs.chipset },
  { label: "Performance", show: (c) => c.specs.performance_tier?.replace("_", " "), rank: (c) => (c.specs.performance_tier ? TIER_RANK[c.specs.performance_tier] : undefined) },
  { label: "RAM", show: (c) => (c.ramGb ? `${c.ramGb} GB` : undefined), rank: (c) => c.ramGb ?? undefined },
  { label: "Storage", show: (c) => (c.storageGb ? `${c.storageGb} GB` : undefined), rank: (c) => c.storageGb ?? undefined },
  { label: "Battery capacity", show: (c) => (c.specs.battery_mah ? `${c.specs.battery_mah.toLocaleString("en-US")} mAh` : undefined), rank: (c) => c.specs.battery_mah },
  { label: "Charging", show: (c) => (c.specs.charging_w ? `${c.specs.charging_w} W` : undefined), rank: (c) => c.specs.charging_w },
  { label: "Screen size", show: (c) => (c.specs.display_inches ? `${c.specs.display_inches}"` : undefined) },
  { label: "Screen refresh rate", show: (c) => (c.specs.refresh_hz ? `${c.specs.refresh_hz} Hz` : undefined), rank: (c) => c.specs.refresh_hz },
  { label: "Screen type", show: (c) => c.specs.panel, rank: (c) => (c.specs.panel ? (c.specs.panel === "OLED" ? 2 : 1) : undefined) },
  { label: "Optical stabilisation", show: (c) => yesNo(c.specs.has_ois), rank: (c) => (c.specs.has_ois === undefined ? undefined : Number(c.specs.has_ois)) },
  { label: "Max video", show: (c) => c.specs.video_max, rank: (c) => (c.specs.video_max ? (c.specs.video_max === "4K" ? 2 : 1) : undefined) },
  { label: "5G", show: (c) => yesNo(c.specs.network_5g), rank: (c) => (c.specs.network_5g === undefined ? undefined : Number(c.specs.network_5g)) },
  { label: "NFC (tap to pay)", show: (c) => yesNo(c.specs.nfc), rank: (c) => (c.specs.nfc === undefined ? undefined : Number(c.specs.nfc)) },
  { label: "Software updates", show: (c) => (c.specs.update_years !== undefined ? `${c.specs.update_years} years` : undefined), rank: (c) => c.specs.update_years },
  { label: "Weight", show: (c) => (c.specs.weight_g ? `${c.specs.weight_g} g` : undefined) },
  { label: "Water resistance", show: (c) => c.specs.ip_rating },
];

const name = (c: Candidate) => `${c.brand} ${c.model}`;

/** Side-by-side comparison with "best" only where values are known for every phone and one is strictly better. */
export function compareVariants(items: Candidate[], usage: Usage, budget?: number) {
  const rows: Row[] = ATTRS.map((attr) => {
    const values = items.map((c) => attr.show(c) ?? NV);
    const ranks = attr.rank ? items.map((c) => attr.rank!(c)) : [];
    let best: number | null = null;
    if (attr.rank && ranks.every((r) => r !== undefined)) {
      const top = Math.max(...(ranks as number[]));
      const winners = ranks.flatMap((r, i) => (r === top ? [i] : []));
      best = winners.length === 1 ? winners[0] : null;
    }
    return { label: attr.label, values, best };
  });

  const phones = items.map((c, i) => ({
    variantId: c.variantId,
    strengths: rows.filter((r) => r.best === i).map((r) => `${r.label}: ${r.values[i]}`),
    weaknesses: rows.filter((r) => r.best !== null && r.best !== i).map((r) => `${r.label}: ${r.values[i]}`),
  }));

  const scored = items
    .map((c) => ({ c, ...scorePhone(c, usage, budget) }))
    .sort((a, b) => Number(a.limitedData) - Number(b.limitedData) || b.score - a.score);
  const usageLabel = PROFILES[usage].label.toLowerCase();
  const verdict = scored.some((s) => s.limitedData)
    ? `Not enough verified specs to name a better fit for ${usageLabel}: compare the details below.`
    : scored.length < 2 || scored[0].score - scored[1].score < 5
      ? `Too close to call for ${usageLabel}: choose on price, size or preference.`
      : `For ${usageLabel}, the ${name(scored[0].c)} is the better fit${
          scored[0].reasons.length ? `: ${scored[0].reasons.slice(0, 2).join("; ")}` : ""
        }.`;

  return { rows, phones, verdict };
}
