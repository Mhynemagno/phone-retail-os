import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getSessionContext } from "@/domains/org/session";
import { LoginForm } from "./login-form";

async function RedirectIfSignedIn() {
  if (await getSessionContext()) redirect("/select-branch");
  return null;
}

const LINK_ERRORS: Record<string, string> = {
  invite: "That link is invalid or has expired. Sign in, or ask for a new link.",
  setup: "Your email is confirmed, but we couldn't finish setting up your company. Sign in to try again.",
  confirmed: "Your email is confirmed. Sign in to continue.",
};

async function LinkError({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  const { error } = await searchParams;
  const message = typeof error === "string" ? LINK_ERRORS[error] : undefined;
  return message ? (
    <p role="alert" className="text-sm text-destructive">
      {message}
    </p>
  ) : null;
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <Suspense fallback={null}>
        <RedirectIfSignedIn />
      </Suspense>
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Sign in</CardTitle>
          <CardDescription>Mobile Retail OS</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Suspense fallback={null}>
            <LinkError searchParams={searchParams} />
          </Suspense>
          <LoginForm />
          <p className="text-sm text-muted-foreground">
            New retailer?{" "}
            <Link href="/signup" className="underline underline-offset-4">
              Create a company account
            </Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
