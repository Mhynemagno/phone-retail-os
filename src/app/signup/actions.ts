"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { finishRegistration } from "@/domains/org/register";
import { signupInput, type SignupInput } from "@/domains/org/signup";
import { createClient } from "@/lib/supabase/server";

export async function signUp(input: SignupInput, captchaToken?: string): Promise<{ error: string } | { checkEmail: true } | void> {
  const parsed = signupInput.safeParse(input);
  if (!parsed.success) return { error: "Some of the information is missing or invalid." };
  const v = parsed.data;
  const h = await headers();
  const origin = h.get("origin") ?? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: v.email,
    password: v.password,
    options: {
      emailRedirectTo: `${origin}/auth/confirm`,
      captchaToken: captchaToken?.slice(0, 4096) || undefined, // verified by Supabase when CAPTCHA is on in Auth settings
      data: { full_name: v.fullName, company_name: v.companyName, branch_name: v.branchName, branch_code: v.branchCode },
    },
  });
  // Generic on purpose: don't reveal whether an email already has an account.
  if (error) return { error: "We couldn't create that account. If you already have one, sign in instead." };
  if (!data.session) return { checkEmail: true }; // email confirmation is on: the company is created after confirming
  const failed = await finishRegistration();
  if (failed) return { error: failed };
  redirect("/select-branch");
}
