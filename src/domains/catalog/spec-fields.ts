// Spec fields for editing and display (keep in step with src/domains/assistant/specs.ts; the server validates strictly).
export type SpecKind = "text" | "number" | "bool" | readonly string[];
export const SPEC_FORM: Array<[key: string, label: string, kind: SpecKind]> = [
  ["chipset", "Chipset", "text"],
  ["performance_tier", "Performance", ["entry", "mid", "upper_mid", "flagship"]],
  ["display_inches", "Display (inches)", "number"],
  ["refresh_hz", "Refresh rate (Hz)", "number"],
  ["panel", "Panel", ["LCD", "OLED"]],
  ["battery_mah", "Battery (mAh)", "number"],
  ["charging_w", "Charging (W)", "number"],
  ["has_ois", "Optical stabilisation", "bool"],
  ["video_max", "Max video", ["1080p", "4K"]],
  ["network_5g", "5G", "bool"],
  ["nfc", "NFC", "bool"],
  ["update_years", "Years of updates", "number"],
  ["os", "Operating system", "text"],
  ["weight_g", "Weight (g)", "number"],
  ["ip_rating", "IP rating", "text"],
];

