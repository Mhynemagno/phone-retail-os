import { z } from "zod";

export const adjustInput = z.object({
  variantId: z.uuid("Choose a product."),
  change: z
    .number({ error: "Enter a whole number, e.g. -1 or 2." })
    .int("Enter a whole number, e.g. -1 or 2.")
    .refine((n) => n !== 0, "The change can't be zero.")
    .refine((n) => Math.abs(n) <= 10_000, "That change is too large."),
  reason: z.string().trim().min(3, "Give a reason (at least 3 characters).").max(500),
});
export type AdjustInput = z.infer<typeof adjustInput>;
