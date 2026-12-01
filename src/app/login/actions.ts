"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { finishRegistration } from "@/domains/org/register";
import { createClient } from "@/lib/supabase/server";

const credentials = z.object({ email: z.email(), password: z.string().min(1) });

export async function signIn(input: { email: string; password: string }): Promise<{ error: string } | void> {
  const parsed = credentials.safeParse(input);
  if (!parsed.success) return { error: "Enter a valid email and password." };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: "Email or password is incorrect." };
  const failed = await finishRegistration(); // a founder who confirmed but never finished setting up
  if (failed) return { error: failed };
  redirect("/select-branch");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
