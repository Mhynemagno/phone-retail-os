# Phase 6b: Company sign-up, opening-stock import, outage procedure

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (chosen). Checkbox steps.

**Goal:**
- A retailer can sign up their own company and becomes its Owner, with a first branch, default roles and payment methods.
- An owner or manager can bring their existing Excel or CSV stock list in as audited opening balances, after a preview that shows every problem row first.
- The runbook gains a manual outage procedure.

**Spec:** [PROJECT_BLUEPRINT.md](../../../PROJECT_BLUEPRINT.md) §12, §13 (import: staged preview, column mapping, normalization, SKU resolution, duplicate detection, error report, audited opening movements, never invent IMEIs or costs; outage procedure) and roadmap D2 (owners sign up themselves).

## Global Constraints

### Sign-up
- **Flow:**
  - Sign-up uses Supabase's own `auth.signUp`, which brings its rate limits and email confirmation.
  - The company is created **only after the email is confirmed**, by the service-role RPC `register_company`. It runs from `/auth/confirm` or on the next sign-in, whichever comes first, and is idempotent.
  - Until then the account belongs to no company and can see or do nothing.
- **Company details:** the company name, owner name, first branch name and branch code travel in `user_metadata`. They are re-validated by `register_company`.
- **Settings to change:** public sign-up must be enabled (local config, and the dashboard for each remote project). This reverses the runbook's earlier "invite only" setting.
- **Email confirmation must stay on whenever sign-up is on** (review C1). Without it, anyone could sign up with a pending invitee's email and get into that account. Three things enforce this:
  - a unit test on `supabase/config.jsonc`;
  - `/signup` refuses to show its form when the auth server auto-confirms;
  - `register_company` requires a confirmed email.
- **Captcha** (Turnstile or hCaptcha) is recommended before public launch. It needs keys from the owner, so it's a follow-up, not part of this phase.

### Import
- **Input:**
  - `.xlsx` (first sheet) or `.csv`, header row first, at most 5,000 rows and 10 MB. Measured locally: 5,000 phones check in about 0.5 s and import in about 1.6 s, against the 8 s statement limit. The server-action body limit is 4 MB.
  - Parsing happens in the browser: `read-excel-file`, pinned exactly, or a small RFC 4180 CSV parser.
- **Columns:**

  | Column | Rule |
  |---|---|
  | `branch_code` | required |
  | `sku` | required |
  | `brand`, `model` | required for a new SKU |
  | `ram_gb`, `storage_gb`, `color` | optional |
  | `tracking` | `serialized`/`quantity`; required for a new SKU, and must match an existing one |
  | `price` | required for a new SKU |
  | `quantity` | quantity items: 1–100,000; serialized: blank or 1 |
  | `unit_cost` | optional, ≥ 0 |
  | `imei` | required for serialized items, Luhn-valid |
  | `imei2` | only for dual-SIM SKUs |

- **Column mapping:** columns are matched by header aliases, and the user can change the mapping before checking.
- **Data rules:**
  - IMEIs must be unique within the file and against existing devices.
  - A counted product's stock at a branch is either costed or not. Cost-less rows can't join costed stock (in the file or already on hand), and the reverse, so no unit ever silently takes another unit's cost.
  - Re-importing the exact same file (same rows) is refused in the check, with the date and person of the earlier import.
  - Archived products and products tracked without IMEIs are refused.
  - A missing IMEI or cost is never invented. A serialized row without an IMEI is an error; a row without a cost imports with no cost and is counted in the preview.
- **Permissions, per row:**
  - `inventory.adjust` at that row's branch.
  - `catalog.manage` to create a new SKU, brand or model.
- **The `import_opening_stock(p_rows, p_commit, p_file_name, p_idempotency_key)` RPC:**
  - Its dry run and its commit share one validation pass, so the preview is exactly what the commit will do.
  - A commit happens only when there are **zero** errors, and is all-or-nothing.
  - Idempotent by key plus payload hash, and stored in `import_batches` as the import history.
- **What a commit writes:**
  - one `OPENING` movement per row (devices individually);
  - balances, with the cost blended into the weighted average only when a cost is given;
  - devices with their identifiers and costs;
  - an audit row.

## Review Focus

1. **Sign-up can't be used to join or take over an existing company.** That covers an existing email, a pending invitee, and re-running registration.
2. **Unconfirmed accounts get nothing,** and `register_company` can't be called by browsers.
3. **Bad import files are refused without crashing:**
   - IMEIs stored as numbers, or in scientific notation;
   - duplicate IMEIs within the file or already in stock;
   - unknown branches;
   - another company's SKU;
   - formula cells, empty rows and huge files.
4. **Importing twice** with the same key is harmless. A second file adds stock, and the preview says it is adding to existing stock.
5. **After an import, every branch's stock agrees with the ledger.**

## Tasks

### Task 1: Migration 0017 `register_company`, pgTAP `160_signup.test.sql`, sign-up flow
- RPC: service role only. It creates the organization, default roles, payment methods, the first branch, and an Owner profile.
  - If the user already has a profile, it returns that profile's org.
  - It raises `invalid_input` on bad names or codes.
- Screens: the `/signup` page, `finishRegistration()` in `/auth/confirm` (type `email`/`signup`) and in sign-in, a "Create a company account" link on `/login`, and a confirm-signup email template.
- e2e `signup.spec.ts`: sign up, land in the new branch as Owner, and see none of the demo company's data. Signing up with an existing email shows the generic message.

### Task 2: Migration 0018 import, pgTAP `170_import.test.sql`, import screen
- `src/domains/import/` holds the CSV parser, the header mapping and the template, all unit-tested.
- `/settings/import` is the wizard: file, then mapping, then check (dry-run report and downloadable error CSV), then import.
- e2e `import.spec.ts`:
  1. Upload a CSV with one bad IMEI: the check shows the row-level error and nothing changes.
  2. Upload the fixed file and import it: the new SKU's stock appears in inventory.

### Task 3: RUNBOOK outage procedure, and the remote auth settings for sign-up

### Task 4: Review, fix, deploy to dev

## Out of scope

- Captcha (needs keys).
- Subscriptions and plan limits (Phase 7).
- A load test against a production-sized stack. A concurrency test already exists; a realistic load test needs the Pro project.
- Importing serial-number-only devices (non-IMEI).
- Importing specs.
