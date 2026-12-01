# Phase 7: Subscriptions (manual invoicing), plan limits, lapse block

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (chosen). Checkbox steps.

**Goal:**
- Every company is on a plan, with a trial or a paid-until date.
- Plan limits on branches and staff are enforced in the database.
- When a company lapses it is fully blocked: only its Owner can still sign in, and only to the billing page.
- A platform admin (us, not a company) records payments by setting the plan and the paid-until date.
- Owners can add branches within their plan.

**Decisions (owner, 2026-11-30, closes roadmap D6):**
- Manual invoicing first. Card processing (e.g. Stripe) comes later.
- Plans and a 14-day trial, as listed below.
- Full block on lapse, with no grace period.

## Global Constraints

- **`plans` (global, seeded):**

  | Plan | Price (AED/month, excl. VAT) | Branches | Staff |
  |---|---|---|---|
  | `STARTER` | 199 | 1 | 5 |
  | `GROWTH` | 499 | 5 | 25 |
  | `BUSINESS` | 999 | unlimited | unlimited |

  "Unlimited" is stored as `null`.
- **`organization_subscriptions(organization_id pk, plan_code, trial_ends_at, paid_until date, updated_by, updated_at)`:**
  - Active means `now() < trial_ends_at` **or** `paid_until >= today` (Dubai date).
  - A missing row counts as **inactive** (fail closed).
- **Who gets what:**
  - `register_company` starts a 14-day trial on `GROWTH`.
  - Companies that already exist get `BUSINESS` with `paid_until = today + 30 days`, so nobody is cut off by the migration.
  - Seeds: Demo Mobiles gets `BUSINESS` until 2099; Second Phones Trading gets `STARTER` until 2099.
- **Lapse block:**
  - `app.current_org_id`, `my_permissions`, `my_scope`, `my_branch_ids` and `is_owner` return nothing for a lapsed company. Every RLS policy and RPC therefore refuses it with no per-feature code.
  - `public.my_subscription()` still answers, so the billing page can show the status.
- **Limits** are enforced by triggers, so every path is covered:
  - Branches: inserting a branch, or reactivating one.
  - Staff: inserting an active profile (invites), or reactivating one. The count includes the Owner.
  - Going over a limit raises the new error code `plan_limit`.
  - Downgrading never removes anything; it only stops new additions.
  - The invite action checks the limit first, so the user sees a clear message rather than an auth error.
- **Platform admins:**
  - Listed in `platform_admins(user_id)`, which is added by SQL only (runbook).
  - RPCs: `am_platform_admin()`, `platform_companies()`, `platform_set_subscription(p_org, p_plan, p_paid_until, p_trial_ends_at)`. Every change is audited.
- **`create_branch(p_code, p_name)`:** needs `branches.manage`. The code follows the existing branch-code rule; a taken code raises `branch_code_taken`.
- **Billing page (`/billing`):**
  - The Owner sees the plan, status, limits and usage, plus how to renew ("contact your Mobile Retail OS account manager"). No payment is taken in the app.
  - Anyone else in a lapsed company sees "your company's subscription has ended; ask your owner".
- **Trial banner:** shown to Owners while their trial has 7 days or fewer left.

## Review Focus

1. **No route around the block:** no data is visible and no RPC succeeds for a lapsed company, including direct API calls and by staff with any role.
2. **Limits can't be bypassed** through invites, reactivation, imports or direct inserts, and they don't block what already exists.
3. **Platform admin powers** are only available to platform admins. A company Owner can't extend their own subscription.
4. **Dates:** paid-until is inclusive through the Dubai day, and trial expiry is exact to the moment.
5. **Existing companies keep working** after the migration.

## Tasks

1. **Migration 0019 and pgTAP `180_subscriptions.test.sql`:** fixtures give companies A and B active subscriptions.
2. **App:**
   - `getSessionContext` gains the subscription;
   - redirects to `/billing` from the branch, settings and central layouts and from select-branch;
   - the billing page and the trial banner;
   - the invite pre-check;
   - `/settings/branches` (list, add, usage);
   - `/platform` (companies, set plan and dates);
   - new error messages.
3. **e2e `subscriptions.spec.ts`:**
   - A platform admin lapses Second Phones Trading.
   - Its owner lands on the billing page and its salesperson sees "ended".
   - Renewing restores access.
   - The Starter owner can't add a second branch until the plan is upgraded to Growth.
   - A company owner can't open `/platform`.
4. **Runbook:** making a platform admin, and recording payments.
5. **Review, fix, deploy to dev.**

## Out of scope

- Card or online payment (Stripe and similar).
- Invoices and PDFs.
- Automatic emails before expiry.
- Self-service plan changes.
- Proration.
