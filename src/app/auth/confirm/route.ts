import { NextResponse, type NextRequest } from "next/server";
import { finishRegistration } from "@/domains/org/register";
import { createClient } from "@/lib/supabase/server";

// Email links land here. Three shapes, depending on which email template Supabase sends:
// - ?token_hash=...&type=...  our own templates (need a custom SMTP sender): verify here;
// - ?code=...                 Supabase's default sign-up email (PKCE): exchange for a session here;
// - #access_token=...         Supabase's default invite email: the fragment never reaches the server, so hand over
//                             to /auth/hash in the browser (browsers keep the fragment across this redirect).
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  const code = params.get("code");
  const to = (path: string) => NextResponse.redirect(new URL(path, request.url));
  const supabase = await createClient();

  if (tokenHash && type === "invite") {
    const { error } = await supabase.auth.verifyOtp({ type: "invite", token_hash: tokenHash });
    if (!error) return to("/account/password");
  } else if (tokenHash && (type === "email" || type === "signup")) {
    const { error } = await supabase.auth.verifyOtp({ type: "email", token_hash: tokenHash });
    if (!error) return to((await finishRegistration()) ? "/login?error=setup" : "/select-branch");
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return to((await finishRegistration()) ? "/login?error=setup" : "/select-branch");
    // Opened in another browser than the one used to sign up: the email is confirmed, so signing in finishes setup.
    return to("/login?error=confirmed");
  } else if (!params.has("error")) {
    return to("/auth/hash");
  }
  return to("/login?error=invite");
}
