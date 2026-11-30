import { z } from "zod";

// Transparent, configurable ranking weights per customer usage (blueprint §6 table).
// Changing a weight here changes rankings everywhere; the unit test validates the shape.
export const USAGES = ["browsing", "gaming", "photography", "business", "everyday", "video", "accessibility"] as const;
export type Usage = (typeof USAGES)[number];

export const CRITERIA = [
  "performance",
  "ram",
  "battery",
  "refresh",
  "display_size",
  "display_quality",
  "camera",
  "storage",
  "connectivity",
  "software",
  "value",
] as const;
export type Criterion = (typeof CRITERIA)[number];

export const PROFILES: Record<Usage, { label: string; description: string; weights: Partial<Record<Criterion, number>> }> = {
  browsing: {
    label: "Browsing & social media",
    description: "WhatsApp, Facebook, YouTube, web",
    weights: { performance: 0.25, ram: 0.2, battery: 0.3, connectivity: 0.25 },
  },
  gaming: { label: "Gaming", description: "Smooth games", weights: { performance: 0.45, ram: 0.25, refresh: 0.3 } },
  photography: { label: "Photography", description: "Photos and video", weights: { camera: 0.6, storage: 0.2, performance: 0.2 } },
  business: {
    label: "Business",
    description: "Work, email, long days",
    weights: { battery: 0.3, storage: 0.2, connectivity: 0.2, software: 0.3 },
  },
  everyday: { label: "Everyday use", description: "A bit of everything", weights: { value: 0.35, performance: 0.3, battery: 0.35 } },
  video: { label: "Watching videos", description: "Movies and streaming", weights: { display_quality: 0.35, display_size: 0.3, battery: 0.35 } },
  accessibility: {
    label: "Easy to use / elderly",
    description: "Big screen, long battery",
    weights: { display_size: 0.5, battery: 0.3, software: 0.2 },
  },
};

export const profilesSchema = z.record(
  z.enum(USAGES),
  z.object({
    label: z.string().min(1),
    description: z.string(),
    weights: z
      .partialRecord(z.enum(CRITERIA), z.number().min(0))
      .refine((w) => Object.values(w).reduce((a, b) => a + (b ?? 0), 0) > 0, "A profile needs some weight"),
  }),
);
