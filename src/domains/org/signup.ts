import { z } from "zod";

// What a founder enters on /signup. The company details ride in user_metadata until the email is confirmed.
export const signupInput = z.object({
  companyName: z.string().trim().min(2, "Enter your company name.").max(120),
  fullName: z.string().trim().min(1, "Enter your name.").max(120),
  branchName: z.string().trim().min(1, "Enter your first branch's name.").max(80),
  branchCode: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{1,20}$/, "Use letters, numbers and dashes, e.g. DXB-01.")
    .transform((s) => s.toUpperCase()),
  email: z.email("Enter a valid email address."),
  password: z.string().min(8, "Use at least 8 characters.").max(72),
});
export type SignupInput = z.input<typeof signupInput>;

export const signupMetadata = z.object({
  full_name: z.string(),
  company_name: z.string(),
  branch_name: z.string(),
  branch_code: z.string(),
});
