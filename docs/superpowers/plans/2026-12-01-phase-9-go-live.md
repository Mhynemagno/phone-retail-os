# Phase 9: Production go-live

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (chosen). Checkbox steps.

**Goal:** make sure everything works on **dev** first, then (later, when wanted) get production running safely. Some steps need the owner's accounts, money or approval; those are the **owner checklist** below. Everything else is engineering in this repo.

**Spec:** [PROJECT_BLUEPRINT.md](../../../PROJECT_BLUEPRINT.md) §13 (backups, tested restore, error monitoring, outage procedure, realistic load), §15 (commercial hosting plans), and §16 scenario 8.

## State on 2026-12-01 (checked, read-only)

- **Production Supabase (`phone-retail-os-prod`, ap-south-1):** active and healthy, with **no migrations applied**.
  - Auth: sign-up on, "Confirm email" on.
- **Vercel production environment:** has `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
  - **`SUPABASE_SECRET_KEY` is missing in both production and preview.** Invites and company sign-up can't complete without it.
- **`main`** has only the scaffold; all phases are on `dev`. Merging into `main` runs CI, then the production migration job, which waits for approval in the GitHub `production` environment.

## Owner checklist (only you can do these)

Do them in this order. Each says where to click.

1. **Plans: not for now.** The owner decided on 2026-12-01 that this is a practice project and stays on the free plans. That's fine for practice, with these limits:
   - free Supabase projects pause after about a week without activity (resume them in the dashboard) and have no daily backups, so the restore drill below can't be done;
   - Vercel Hobby is non-commercial only.

   Upgrade to Pro only before real shops use it.
2. **Secrets in Vercel:** Settings → Environment Variables, both as type *Sensitive*.
   - **Production:** `SUPABASE_SECRET_KEY`, the secret key of the prod project.
   - **Preview:** `SUPABASE_SECRET_KEY`, the secret key of the dev project.
3. **Email sender:**
   - Create a Resend (or similar) account and verify your domain.
   - In **both** Supabase projects, go to Authentication → SMTP and set the sender. The built-in sender allows only a few emails an hour.
4. **Production auth settings** (Supabase prod → Authentication). Follow the RUNBOOK section "Remote auth settings":
   - Site URL is the production domain; add the redirect URLs.
   - Keep "Confirm email" **on**.
   - Paste the email templates: "Confirm signup" and "Invite user".
5. **Captcha** (before advertising sign-up publicly):
   - Create a Cloudflare Turnstile widget.
   - Put its **secret** in Supabase prod → Authentication → Attack Protection → CAPTCHA.
   - Put its **site key** in Vercel Production as `NEXT_PUBLIC_TURNSTILE_SITE_KEY`.
6. **GitHub:**
   - Protect `main`: require pull requests and the CI checks.
   - Review and merge the `dev` → `main` pull request.
   - **Approve** the "Deploy database → production" job. This applies the migrations to prod.
7. **After the first production deploy:**
   - Sign up or create your own account on prod and make yourself platform admin (RUNBOOK SQL).
   - Run the load test against prod using a throwaway company, then delete that company.
   - Do the **restore drill** (RUNBOOK).
8. **Error monitoring:** decide whether Vercel's runtime logs are enough for the pilot, or add a service (e.g. Sentry: create a project and give me the DSN).
   - Until then, server errors are logged in one structured line each, with a digest the user can quote.

## Engineering tasks (this repo)

### Task 1: Sign-up captcha, off until a site key exists
- `/signup` renders Cloudflare Turnstile only when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set, and passes its token as `captchaToken` to `auth.signUp`. Supabase verifies it once captcha is on in Auth settings.
- Without the key, behaviour is unchanged, so the e2e tests stay as they are. The env schema accepts the optional key.

### Task 2: CI guard on remote auth settings
- `scripts/check-auth-settings.mjs <url> <publishable-key>` fails when sign-up is on and email confirmation is off (the Phase 6b C1 takeover).
- `db-deploy.yml` runs it after migrating, for that environment's project. Project URLs and publishable keys are public values, kept in the workflow.

### Task 3: Server error reporting hook
- `src/instrumentation.ts` `onRequestError` logs one JSON line per server error: digest, method, path, route, error name and message. Never request bodies or cookies.
- Vercel keeps these logs. A vendor can be plugged in here later.

### Task 4: Load test script and local baseline
- `scripts/load-test.mjs`:
  - N virtual staff sign in through Supabase Auth.
  - For a set duration they mix reads: branch stock, the POS catalog, the assistant, `report_sales_daily`.
  - They also make counted-product sales through `complete_sale`, each with its own idempotency key.
  - It reports p50/p95/p99 and the error rate per operation, then checks stock against the ledger.
- Pass criteria for the pilot: p95 under 800 ms for reads and under 1,500 ms for sales, error rate 0%, ledger clean.
- Record the local baseline in the RUNBOOK.

### Task 5: RUNBOOK go-live
- Owner checklist pointer, restore drill procedure, how to run the load test, and the error-log format.

### Task 6: Push to `dev`; open the `dev` → `main` pull request
- **Not merged.** Merging and approving the production deploy are the owner's steps (checklist 6).

## Review Focus

1. The captcha path can't be bypassed in a way that matters. Supabase enforces captcha server-side once it's enabled, so the app's widget is only how the token is obtained.
2. Error logs never contain secrets or personal data (no bodies, cookies, query strings or IMEIs).
3. The load test can't be pointed at real data by accident: it refuses a company that isn't named `LOADTEST*`, unless the target is local.
4. The CI guard fails closed on network errors.

## Out of scope

- Card payments.
- Choosing an error-monitoring vendor.
- Custom domain DNS (owner).
