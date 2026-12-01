import { z } from "zod";

// Verified product specifications (product_models.specs merged with product_variants.spec_overrides).
// Unknown or invalid values are dropped: a missing spec is "not verified", never guessed.
const SCHEMA = {
  chipset: z.string().min(1).max(80),
  performance_tier: z.enum(["entry", "mid", "upper_mid", "flagship"]),
  display_inches: z.number().min(3).max(9),
  refresh_hz: z.number().int().min(30).max(240),
  panel: z.enum(["LCD", "OLED"]),
  battery_mah: z.number().int().min(500).max(20000),
  charging_w: z.number().min(1).max(300),
  has_ois: z.boolean(),
  video_max: z.enum(["1080p", "4K"]),
  network_5g: z.boolean(),
  nfc: z.boolean(),
  update_years: z.number().int().min(0).max(10),
  os: z.string().min(1).max(40),
  weight_g: z.number().min(50).max(600),
  ip_rating: z.string().min(1).max(10),
} as const;

/** Every spec field, for editing. Strict: a value that doesn't fit is an error, never silently dropped. */
export const SPEC_FIELDS = SCHEMA;
export const specsInput = z.object(SCHEMA).partial().strict();

export type Specs = { [K in keyof typeof SCHEMA]?: z.infer<(typeof SCHEMA)[K]> };

export function parseSpecs(raw: unknown): Specs {
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(SCHEMA)) {
    const parsed = schema.safeParse((raw as Record<string, unknown>)[key]);
    if (parsed.success) out[key] = parsed.data;
  }
  return out as Specs;
}
