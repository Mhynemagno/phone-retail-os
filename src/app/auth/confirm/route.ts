import { NextResponse, type NextRequest } from "next/server";
import { finishRegistration } from "@/domains/org/register";
import { createClient } from "@/lib/supabase/server";

// Invite and sign-up confirmation emails link here with a one-time token_hash; verifying it signs the person in.
export async function GET(request: NextRequest) {
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type");
  if (tokenHash && type === "invite") {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ type: "invite", token_hash: tokenHash });
    if (!error) return NextResponse.redirect(new URL("/account/password", request.url));
  }
  if (tokenHash && (type === "email" || type === "signup")) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ type: "email", token_hash: tokenHash });
    if (!error) {
      const failed = await finishRegistration();
      return NextResponse.redirect(new URL(failed ? "/login?error=setup" : "/select-branch", request.url));
    }
  }
  return NextResponse.redirect(new URL("/login?error=invite", request.url));
}
