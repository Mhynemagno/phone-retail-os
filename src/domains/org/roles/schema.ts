import { z } from "zod";
import { PERMISSIONS, type Permission } from "../permissions";

export const BRANCH_SCOPES = ["SINGLE", "MULTIPLE", "ALL"] as const;

export const roleInput = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(50, "Keep it under 50 characters."),
  description: z.string().trim().max(200, "Keep it under 200 characters."),
  branchScope: z.enum(BRANCH_SCOPES),
  maxDiscountPct: z.number({ error: "Enter a number." }).min(0).max(100, "Must be between 0 and 100."),
  permissions: z.array(z.enum(PERMISSIONS as unknown as [Permission, ...Permission[]])),
});
export type RoleInput = z.infer<typeof roleInput>;
