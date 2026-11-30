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

export default function LoginPage() {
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
