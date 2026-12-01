// Fails (exit 1) when a Supabase project allows sign-up without email confirmation: anyone could then sign up with
// a pending invitee's email and get into that account (Phase 6b review C1). Fails closed on any error.
// Usage: node scripts/check-auth-settings.mjs <project-url> <publishable-key> [label]
const [url, key, label = url] = process.argv.slice(2);
if (!url || !key) {
  console.error("usage: check-auth-settings.mjs <project-url> <publishable-key> [label]");
  process.exit(1);
}
try {
  const res = await fetch(`${url.replace(/\/$/, "")}/auth/v1/settings`, { headers: { apikey: key }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const s = await res.json();
  if (typeof s.disable_signup !== "boolean" || typeof s.mailer_autoconfirm !== "boolean") throw new Error("unexpected settings response");
  if (!s.disable_signup && s.mailer_autoconfirm) {
    console.error(`${label}: UNSAFE: sign-up is on and "Confirm email" is off. Turn "Confirm email" on in Supabase Auth settings.`);
    process.exit(1);
  }
  console.log(`${label}: ok (sign-up ${s.disable_signup ? "off" : "on"}, email confirmation on)`);
} catch (e) {
  console.error(`${label}: could not check auth settings: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
