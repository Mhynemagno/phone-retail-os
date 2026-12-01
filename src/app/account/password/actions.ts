"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export async function setPasswordAction(password: string): Promise<{ error: string } | void> {
  if (!z.string().min(8).max(72).safeParse(password).success) return { error: "Use 8 to 72 characters." };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: "We couldn't save that password. Try a different one." };
  redirect("/select-branch");
}
