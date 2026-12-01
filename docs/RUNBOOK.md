# Runbook

## Local development

Requirements: Node 24, Docker Desktop running.

```bash
npm install
npm run db:start        # local Supabase (API :54321, DB :54322, Studio :54323, mail :54324)
npm run db:reset        # re-apply migrations + seeds (test helpers and fictional demo data)
npm run dev             # app on http://localhost:3000
```

`.env.local` points the app at the **cloud dev** project. To run the app against the local stack instead, copy the
values from `npx supabase status` (`API_URL`, `PUBLISHABLE_KEY`, `SECRET_KEY`).

Demo logins (local only, password in `tests/e2e/demo.ts`): `owner@demo.test`, `area.dubai@demo.test`,
`manager.deira@demo.test`, `sales.deira@demo.test`, `clerk.barsha@demo.test`, `sales.sharjah@demo.test`,
`new.hire@demo.test` (unassigned), and a second company: `owner@second.test`, `sales@second.test`.

Invite emails sent locally land in Mailpit at http://127.0.0.1:54324.

After changing auth settings in `supabase/config.jsonc`, restart the stack (`npx supabase stop && npx supabase start`);
`db reset` does not reload auth config.

## Tests

| Command | What it covers |
|---|---|
| `npm test` | Unit tests (Vitest) |
| `npm run test:db` | Database tests (pgTAP): constraints, RLS per role, RPCs |
| `npm run test:int` | Concurrency/integration tests against the local DB |
| `npm run test:e2e` | Browser tests (Playwright) against the local stack; resets the local DB |

## Environments

| | Dev | Production |
|---|---|---|
| Git branch | `dev` | `main` |
| Supabase project | `phone-retail-os-dev` (`flpgjmqaafmfntixvmcr`) | `phone-retail-os-prod` (`wowauwwobpqrrsqjjroh`) |
| Vercel | Preview + Development | Production |
| GitHub environment | `dev` | `production` (requires approval) |

Secrets: each GitHub environment holds `SUPABASE_DB_URL` (session-pooler connection string). Vercel holds
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` (Sensitive) per environment.

## Database migrations

1. `npx supabase migration new <name> </dev/null` (the command reads stdin, so give it `/dev/null`).
2. Write SQL, add pgTAP tests, `npm run db:reset && npm run test:db`.
3. `npm run db:types` and commit `src/types/database.ts` (CI fails if it's stale).
4. Push to `dev`: the **Deploy database** workflow runs the DB tests on a fresh local stack, then applies the
   migration to the dev project.
5. Merge `dev` → `main`: the workflow waits for approval in the `production` environment, then applies it to prod.

Never run `supabase db push` against a remote project from a laptop, and never use `--include-seed` remotely.
Recommended: protect `main` on GitHub (require pull requests and the CI checks) so production only receives reviewed code.

**A bad migration reached a remote project:** don't edit or delete the applied migration file. Write a new migration
that fixes or reverts it (roll forward), test it locally, and promote it the same way.

## Remote auth settings (set once per project in the Supabase dashboard)

Local settings live in `supabase/config.jsonc`; remote projects need the equivalent by hand:

- **Authentication → Sign In / Providers:** **enable** "Allow new users to sign up" and keep **"Confirm email" on**.
  **Never turn "Confirm email" off while sign-up is on:** anyone could then sign up with a pending invitee's email
  and walk into that account. `/signup` refuses to show its form if it detects this, but the hole is in the auth
  server, not the app. (Check: `curl https://<ref>.supabase.co/auth/v1/settings -H "apikey: <publishable key>"` must
  show `"mailer_autoconfirm":false`.)
  Company owners sign up at `/signup`; their company is only created after they confirm their email, and an
  unconfirmed or company-less account can see and do nothing. Staff still join by invite. (Before public launch,
  also turn on **Attack Protection → CAPTCHA** with Turnstile or hCaptcha keys, and add the widget to `/signup`.)
- **Authentication → URL Configuration:** Site URL = the app URL for that environment; add redirect URLs
  `https://<app-domain>/**` (and `https://*-mhynemagno1.vercel.app/**` for dev previews).
- **Email templates are optional.** Supabase only lets you edit them once a custom SMTP sender is set up. The app
  also handles Supabase's default emails: sign-up links come back as `?code=...` and invites as `#access_token=...`
  (handled by `/auth/confirm` and `/auth/hash`). Use our templates once SMTP is configured:
- **Authentication → Emails → Confirm signup:** subject "Confirm your Mobile Retail OS account", body from
  `supabase/templates/confirmation.html` (links to `/auth/confirm`, which creates the company).
- **Authentication → Emails → Invite user:** use the body of `supabase/templates/invite.html`. App invites link to
  `/auth/confirm`; dashboard invites (no redirect URL) link to the Site URL root, which the app forwards to
  `/auth/confirm`.
- **Authentication → SMTP:** configure a real sender (e.g. Resend) before inviting real staff; the built-in sender is
  limited to a few emails per hour.

## Onboarding a new company

1. The owner signs up at `/signup` (company, their name, first branch, email, password) and confirms their email.
2. They invite staff in **Settings → Staff** and adjust roles in **Settings → Roles**.
3. They bring in existing stock in **Settings → Import stock** (download the template, fill one row per phone with its
   IMEI or per counted product with a quantity, check, then import). The check lists every problem row; nothing is
   imported until the whole file is clean. Then count the shelves and compare with **Business Central → Stock now**
   before going live (blueprint §13).

## Subscriptions (manual invoicing)

Plans: **Starter** AED 199/month (1 branch, 5 staff), **Growth** AED 499 (5 branches, 25 staff), **Business** AED 999
(unlimited), all excluding VAT. New companies get a 14-day Growth trial. When a trial or paid period ends, the company
is fully blocked: its owner can only see **Plan & billing**, and staff see "subscription has ended". Nothing is deleted.

**After first deploying migration 0019:** every company that already existed is paid until 30 days after the
deploy date, then it is blocked. Before then, create a platform admin (below) and record each company's real dates.

**Make someone a platform admin** (us, not a company; once per person, in the project's SQL editor). They sign up or
are created in Authentication → Users first, then:

```sql
insert into public.platform_admins (user_id) select id from auth.users where email = '<admin email>';
```

**Record a payment:** sign in as the platform admin; you land on **/platform**. For the company, choose the plan and
set **Paid until** (inclusive, Dubai date), then **Save**. Every change is in the company's audit log. To extend a
trial, set **Trial ends** instead. Plan limits stop new branches and staff above the limit; downgrading never removes
anything that already exists.

## Outage procedure (MVP is online-only)

If the app or Supabase is unreachable, keep selling on paper and enter everything afterwards. Nothing syncs on its own.

**During the outage (each branch):**
1. Check [status.supabase.com](https://status.supabase.com) and [vercel-status.com](https://www.vercel-status.com), and the
   shop's internet. Tell the owner.
2. Use the paper **manual sales log** (one line per sale): time, cashier, each item's SKU **and IMEI for phones**,
   price, discount, payment method and reference (card slip, Tabby/Tamara order number). Give customers a handwritten
   receipt with the same details.
3. Sell phones only by scanning or reading the IMEI from the box, and only stock you can see on the shelf. **Don't
   promise stock at another branch**, and don't dispatch or receive transfers (park deliveries unopened, note them).
4. No returns or voids during the outage: note the request and ask the customer to come back.

**After service is back (manager, same day):**
1. Each cashier signs in and enters **their own** logged sales in the POS in time order, with the same payment
   references (a sale is credited to whoever enters it, so this keeps staff sales right). Add the outage note to the
   customer name field, e.g. `Outage 14:20`. If a phone shows as not in stock, stop and investigate before continuing
   (it may have been sold twice).
2. Process parked deliveries and transfers.
3. Open **Business Central** for the day: the stock check must say every balance agrees with the stock movement
   history, and **Daily cash** must match the cash in the drawer. Investigate differences with the paper log.
4. File the paper log with the day's cash-up.

Known limits: sales entered afterwards carry the entry time, not the paper time, so that day's hourly figures shift.

## Free phone-model list

Unknown phones are first looked up in a stored copy of a free TAC list (first 8 IMEI digits -> brand and model), before
any paid provider. Source: [MoazEb/tac-database](https://github.com/MoazEb/tac-database) (MIT licence; built from
Osmocom's list and Optus' public TAC list). Plan: `docs/superpowers/plans/2026-12-01-free-tac-list.md`.

- **Load or refresh:** the "Load phone-model list" workflow runs when `.github/workflows/tac-list.yml` changes on `dev`
  (dev project) or `main` (production, needs approval). To refresh, set `TAC_LIST_COMMIT` there to a newer commit of
  that repository and push. Once the file is on `main` it can also be run by hand (Actions -> Run workflow). It replaces
  the whole list in one transaction (~275k rows, ~26 MB) and refuses a file with fewer than 100,000 rows.
- **First deploy to a project:** migration 0023 must be applied before the list loads; if the load ran first and
  failed, re-run that workflow run.
- **Locally:** `npx supabase db reset` seeds one fictional TAC. For the full list:
  `DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres node scripts/load-tac-list.mjs tac_full.csv`.
- The list is shared by every company and only readable through `lookup_tac_model()` (needs `inventory.receive`).
- **Licence:** the repo is MIT, but some of its sources carry other terms (Osmocom's list is reportedly CC-BY-SA). Fine for the
  practice project; get this checked before charging real shops.

## Outside IMEI lookup (optional)

When staff receive a phone whose IMEI prefix the shop has never seen, the app can ask an outside IMEI database what
model it is and pre-select the matching product. Plan: `docs/superpowers/plans/2026-12-01-imei-lookup.md`.

- **Off until configured.** In Vercel (Preview for dev, Production for prod), add server-only variables:
  `IMEI_LOOKUP_PROVIDER` = `hicelltek` (or `imeicheckpro`) and `IMEI_LOOKUP_API_KEY` = your key, then redeploy.
- **Only the first 8 digits (TAC: the model, not the phone) are sent.** Nothing the provider returns is stored (their
  terms forbid it); staff confirming the product saves the shop's own "this prefix = this product" mapping, so each
  model is looked up once.
- **Cost cap:** 50 outside lookups per company per day; then the normal "pick the product" dialog is used.
- **Choosing a provider (do this before paying):** sign up for HiCellTek's free trial (100 lookups / 14 days), add the
  key on dev, then receive ~20 real phones from your stock, including your best sellers and a few rare models. Count
  how many are identified correctly. Read the provider's terms on storing results before going live.
- **If a provider is down or slow** (4 s timeout), receiving works exactly as before; a warning line with the TAC (never
  the IMEI) appears in the logs.

## Server region

`vercel.json` runs the app's server functions in **bom1 (Mumbai)**, next to both Supabase projects (ap-south-1).
Before this (2026-12-01) they ran in iad1 (Washington, D.C.), so every database call crossed the world. If the
database ever moves, move this region with it.

## Go-live (Phase 9)

The owner checklist (plans, secrets, email sender, production auth settings, captcha, GitHub approval) is in
[docs/superpowers/plans/2026-12-01-phase-9-go-live.md](superpowers/plans/2026-12-01-phase-9-go-live.md). Production
migrations only run when `dev` is merged into `main` **and** the "Deploy database → production" job is approved.

**Auth settings guard:** the "Auth settings check" workflow runs on every push and daily. It fails if either project
has sign-up on with "Confirm email" off (anyone could take over a pending invitee's account). Run it yourself:
`node scripts/check-auth-settings.mjs https://<ref>.supabase.co <publishable key> <label>`.

**Load test** (before real data; never on a real company: the script refuses any company not named `LOADTEST...`
unless the target is local):

```bash
LOADTEST_URL=https://<ref>.supabase.co LOADTEST_KEY=<publishable key> LOADTEST_USERS=<owner email>,<staff email> LOADTEST_PASSWORD=<their password> node scripts/load-test.mjs --branch <code> --sku <counted SKU> --vus 20 --seconds 60
```

Pass: reads p95 < 800 ms, sales p95 < 1,500 ms, no errors, every balance agrees with the ledger. Local baseline
(2026-12-01, 20 staff, 30 s): 1,715 operations, p95 4 ms (reads) / 7 ms (sales), 0 errors, ledger clean. Delete the
LOADTEST company afterwards (platform admin, SQL editor: `delete from public.organizations where name like 'LOADTEST%'`).

**Restore drill** (Supabase Pro; do it once before go-live, then quarterly):
1. Supabase prod → Database → Backups: note the latest daily backup time.
2. Restore it **into a new, temporary project** (never over prod): Backups → "Restore to a new project".
3. In the temporary project's SQL editor check: `select count(*) from public.sales;`,
   `select count(*) from public.inventory_movements;`, and that `select * from app.inventory_reconciliation_issues();`
   returns no rows.
4. Write down how long it took and what was checked, then pause/delete the temporary project.

**Server errors:** each one is a single JSON line in Vercel → Logs (`"level":"error"`), with a `digest` the user sees
on the error page. The line never contains request bodies, cookies, headers or query strings. Search the logs by
digest when someone reports a problem.

