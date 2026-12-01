"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { createBrowserClient } from "@/lib/supabase/client";
import { finishRegistrationAction } from "./actions";

// Supabase's default invite email signs people in with tokens in the URL fragment (#access_token=...), which only
// the browser can read. Store the session, wipe the tokens from the address bar, and send them on.
export default function AuthHashPage() {
  const router = useRouter();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const hash = new URLSearchParams(window.location.hash.slice(1));
    window.history.replaceState(null, "", window.location.pathname); // tokens out of history and screenshots
    const access_token = hash.get("access_token");
    const refresh_token = hash.get("refresh_token");
    if (!access_token || !refresh_token) return router.replace("/login?error=invite");
    void (async () => {
      const { error } = await createBrowserClient().auth.setSession({ access_token, refresh_token });
      if (error) return router.replace("/login?error=invite");
      const type = hash.get("type");
      if (type === "invite" || type === "recovery") return router.replace("/account/password");
      router.replace((await finishRegistrationAction()) ? "/login?error=setup" : "/select-branch");
    })();
  }, [router]);
  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <p role="status" className="text-sm text-muted-foreground">
        Signing you in…
      </p>
    </main>
  );
}
