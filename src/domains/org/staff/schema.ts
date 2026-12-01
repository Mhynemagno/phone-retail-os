import { z } from "zod";

export const assignInput = z.object({
  roleId: z.uuid().nullable(),
  branchIds: z.array(z.uuid()),
  isActive: z.boolean(),
});
export type AssignInput = z.infer<typeof assignInput>;

export const inviteInput = z.object({
  fullName: z.string().trim().min(1, "Enter their name.").max(100),
  email: z.email("Enter a valid email address."),
  roleId: z.uuid("Choose a role."),
  branchIds: z.array(z.uuid()),
});
export type InviteInput = z.infer<typeof inviteInput>;
