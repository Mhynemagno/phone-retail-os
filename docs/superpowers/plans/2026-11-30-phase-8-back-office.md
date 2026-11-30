# Phase 8: Back office for go-live (catalog, company settings, device history, audit log)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (chosen). Checkbox steps.

**Goal:** close the gaps a real shop hits in its first week. Today it can't:
- add a new phone model, except by Excel import;
- change prices or branch prices;
- set its VAT rate or payment-method fees;
- look up one phone's full history;
- read its audit log.

The roadmap's route list already promises all of these: `/b/[code]/catalog`, `/b/[code]/devices/[deviceId]`, `/settings` and the audit viewer.

**Architecture:**
- **Catalog** writes keep using the existing RLS insert and update policies (`catalog.manage`). A new trigger audits price changes and archiving.
- **Company settings** have no write path yet, so they get two audited `security definer` RPCs.
- **Device history and the audit log** are read-only screens over existing tables, shown through RLS.

**Spec:** [PROJECT_BLUEPRINT.md](../../../PROJECT_BLUEPRINT.md):
- §3 (identity hierarchy);
- §6 (verified specs, with source and date);
- §8 (VAT stored per sale; payment fees);
- §12 (restrict IMEI access; audit sensitive operations);
- §13 (CSV export).

Earlier phases' Global Constraints apply.

## Global Constraints

### Catalog (`/b/[code]/catalog`, `/b/[code]/catalog/[modelId]`)
- **Who:** anyone with `inventory.view` may view; `catalog.manage` may edit.
- **List:** brands → models → variants, with search by brand, model or SKU, and on-hand stock at this branch.
- **Create:**
  - A brand, or a model under a brand.
  - A variant with SKU, RAM, storage, colour, condition, tracking, default price, and IMEI count (0, 1 or 2; serialized only).
  - The SKU must match the existing `^\S{1,64}$` rule and be unique per company.
- **Edit:**
  - Default price.
  - This branch's price override (set or clear).
  - Colour and condition.
  - Archive or reactivate a variant. Archived variants can't be sold, received or imported; stock already on hand stays visible.
  - Tracking method, but only while the existing `tracking_method_locked` trigger allows it.
- **Specs** (model-level, per the Phase 3 spec schema):
  - Edited as typed fields. Unknown keys are never written.
  - Saving specs sets `spec_source` (required text) and `spec_verified_at = now()`.
- **Audit:** a trigger writes an `audit_logs` row whenever `product_variants.default_price`, `branch_prices.price` or `product_variants.is_active` changes, with the before and after values.

### Company settings (`/settings/company`, `settings.manage`)
- **`save_company_settings(p_name, p_vat_rate)`:**
  - Name: 2–120 characters.
  - VAT: 0–0.25, given as a percentage in the UI.
  - Each sale already stores its own rate, so changing VAT never touches past sales.
- **`save_payment_method(p_id, p_code, p_name, p_fee_pct, p_is_active)`:**
  - Creates a method, or edits its name, fee and active flag.
  - The code is immutable once used by a payment.
  - At least one active method must remain.
  - Fees apply only to future payments (each payment stores its own fee).
- Both write an audit row.

### Device history (`/b/[code]/devices/[deviceId]`)
- **Who:** `inventory.view` at the branch where the device is now, or where any of its movements happened. RLS on `device_units` and `inventory_movements` already enforces this.
- **Shows:** IMEIs, model and SKU, current status and branch, acquisition cost (`costs.view` only), and a timeline of every movement. Each timeline entry links to its source document: receipt, sale, return, transfer, quarantine release, adjustment or import.
- **Found from:** a scanned or typed IMEI on the inventory page (existing lookup), and the receipt, sale and transfer pages.

### Audit log (`/settings/audit`, `audit.view`, all-branch roles per the existing policy)
- Newest first.
- Filters: date range (Dubai), action, person.
- Shows who, when, what, the reason, and a readable before/after.
- Platform admin actions are labelled "Mobile Retail OS (platform)".
- CSV export of the filtered rows.

### Small carry-overs
- A platform admin who also belongs to a company gets a "Platform admin" link in the branch header.
- An invite that fails on the staff limit after the pre-check shows the plan-limit message.
- A dual-SIM row missing its second IMEI says so, instead of "described differently".

## Review Focus

1. **Catalog edits can't reach other companies.** Covers crafted ids, branch prices for another company's branch, and SKUs that clash case-sensitively.
2. **Archiving behaves.** An archived variant disappears from POS search and the assistant, but stays visible in inventory and history. Sales already completed are untouched.
3. **VAT and fee changes never alter past sales or payments,** and Business Central totals for old periods don't change.
4. **Device history doesn't leak:**
   - IMEIs and costs from a branch the user can't see;
   - a device that moved to such a branch.

   Visibility is decided per movement row by RLS, and cost needs `costs.view`.
5. **Audit log entries can't be edited or deleted by anyone,** and reading them follows `audit.view`.

## Tasks

### Task 1: Migration 0020 and pgTAP `190_back_office.test.sql`
- Price and archive audit trigger, `save_company_settings` and `save_payment_method`, with the hardening allowlist updated.
- **Tests:**
  - price and branch-price changes are audited with before and after;
  - archived variants are refused by `complete_sale`, receiving and import;
  - a VAT change leaves old sales' VAT unchanged;
  - a payment-method fee change leaves old payments' fees unchanged;
  - the last active payment method can't be deactivated;
  - non-managers and other companies get `forbidden`;
  - nobody can update or delete audit rows.

### Task 2: Catalog screens
- `src/domains/catalog/*` (queries, actions with Zod, forms) and the catalog pages.
- e2e `catalog.spec.ts`: a manager creates a model and variant; sets a Deira price override that the POS then charges; archives a variant, which then disappears from the POS and assistant; edits specs with a source, which then shows as verified in the assistant.

### Task 3: Company settings and payment methods screen
- e2e: change VAT from 5% to 0%. A new sale shows no VAT; an old receipt still shows 5%.

### Task 4: Device history
- Linked from the inventory lookup and from the document pages.
- e2e: a phone received at Deira, transferred to Al Barsha and sold there shows all four steps for an owner. A Deira-only salesperson can't open the device after it left Deira, and Al Barsha's clerk sees no cost.

### Task 5: Audit log viewer, with CSV
- e2e: an owner sees a price change and a role change with before and after. A branch manager gets the not-found page.

### Task 6: Small carry-overs, review, fix, deploy to dev

## Out of scope (Phase 9: production go-live, needs owner decisions and accounts)

- Promoting `dev` to `main`/production, with approval.
- Supabase Pro (backups, no pausing) and Vercel Pro (commercial use).
- A custom SMTP sender (e.g. Resend).
- Sign-up captcha keys.
- Error monitoring.
- A restore drill.
- A load test on the Pro project.
- The first real platform admin, and production auth settings.
- Card payments (Stripe) if wanted.
