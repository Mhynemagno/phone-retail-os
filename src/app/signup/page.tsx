import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getSessionContext } from "@/domains/org/session";
import { publicEnv } from "@/lib/env";
import { SignupForm } from "./signup-form";

async function RedirectIfSignedIn() {
  if (await getSessionContext()) redirect("/select-branch");
  return null;
}

// Sign-up is only safe with email confirmation on: without it, signing up with a pending invitee's email would
// sign the stranger into that account. If the auth server says otherwise, don't offer the form at all.
async function SignupGate() {
  const env = publicEnv();
  let safe = false;
  try {
    const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY },
      cache: "no-store",
    });
    const settings = (await res.json()) as { disable_signup?: boolean; mailer_autoconfirm?: boolean };
    safe = res.ok && settings.disable_signup === false && settings.mailer_autoconfirm === false;
    if (res.ok && settings.mailer_autoconfirm) console.error("Sign-up disabled: turn on 'Confirm email' in Supabase Auth settings.");
  } catch {
    safe = false;
  }
  if (!safe) {
    return (
      <p role="alert" className="text-sm">
        Company sign-up isn&apos;t available right now. Please contact us to open an account.
      </p>
    );
  }
  return <SignupForm captchaSiteKey={env.NEXT_PUBLIC_TURNSTILE_SITE_KEY} />;
}

export default function SignupPage() {
  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <Suspense fallback={null}>
        <RedirectIfSignedIn />
      </Suspense>
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Create a company account</CardTitle>
          <CardDescription>For shop owners. Staff join by invitation from their manager.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
            <SignupGate />
          </Suspense>
          <p className="text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link href="/login" className="underline underline-offset-4">
              Sign in
            </Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
