# Implementation Roadmap

Implements [PROJECT_BLUEPRINT.md](../PROJECT_BLUEPRINT.md). This is the architecture-level plan (domains, routes, schema, RLS, migrations, tests, phases). Each phase gets its own task-level plan in `docs/superpowers/plans/` when it starts. Phase 1 is in [2026-11-30-phase-1-foundation.md](superpowers/plans/2026-11-30-phase-1-foundation.md).

## Tenancy model (SaaS)

The product is sold by subscription to many companies. Each subscribing **company** is an `organizations` row (the tenant) with its own branches, staff, catalog, stock, sales and settings, fully isolated from every other company.

- Every user belongs to exactly **one company** and has exactly **one role** in it.
- The **role** decides what they can do (permissions) and how many branches they can work in (**branch scope**: one branch, several branches, or all branches). Which branches is set per person.
- Example: branch 1 has employees A, B, C; branch 2 has E, F, G. They're on single-branch roles and only ever see their own branch. An Area Manager on a several-branch role assigned to branches 1 and 2 sees both, and never branch 3.
- Each company's admin can edit the default roles and create custom ones (see "Roles and permissions" below).
- One shared database for all companies (one per environment). Isolation is enforced by `organization_id` on every tenant table, composite FKs and RLS, not by separate databases.

## Roles and permissions

**Permissions are fixed and defined by the app** (the code enforces them, so a company can't invent new ones). **Roles are data**, defined per company, and are bundles of permissions plus a branch scope and a discount limit. Every company starts with five default roles. The admin can edit them (except Owner), delete unused ones, and create custom ones (e.g. "Cashier", "Senior Sales").

### Permission catalog

| Module | Permission | Meaning |
|---|---|---|
| Inventory | `inventory.view` | See stock and devices in their branches |
| | `inventory.receive` | Run receiving sessions (enter supplier costs on the receipt) |
| | `inventory.adjust` | Stock counts and corrections (reason required) |
| Costs | `costs.view` | See acquisition costs, stock value at cost, margins |
| Catalog | `catalog.manage` | Create and edit brands, models, SKUs, identifiers, prices |
| Selling | `assistant.use` | Smart Sales Assistant and comparison |
| | `sales.create` | Use the POS and complete sales |
| | `sales.discount` | Give discounts up to the role's max discount % |
| | `sales.view_branch` | See all sales in the branch (without it: only their own) |
| | `sales.return` | Process returns |
| | `sales.void` | Void sales |
| Transfers | `transfers.request` / `.approve` / `.dispatch` / `.receive` | Each step of the transfer workflow |
| Reports | `reports.view` | Operational dashboards (units, stock, low stock, transfers) |
| | `reports.financial` | Profit, margin, payment fees, cash reconciliation |
| Admin | `staff.manage` | Invite staff, assign roles and branches (limits below) |
| | `roles.manage` | Create and edit roles |
| | `branches.manage` | Create and edit branches |
| | `settings.manage` | Company settings: VAT, payment methods |
| | `import.run` | Excel import |
| | `audit.view` | Read the audit log |

### Default roles (created for every new company)

| Permission | Owner | Area Manager | Branch Manager | Salesperson | Stock Clerk |
|---|:-:|:-:|:-:|:-:|:-:|
| Branch scope | All branches | Several | One | One | One |
| Max discount | 100% | 20% | 15% | 5% | 0% |
| inventory.view | ✓ | ✓ | ✓ | ✓ | ✓ |
| inventory.receive / adjust | ✓ | ✓ | ✓ | | ✓ |
| costs.view | ✓ | ✓ | ✓ | | |
| catalog.manage | ✓ | ✓ | ✓ | | |
| assistant.use, sales.create, sales.discount | ✓ | ✓ | ✓ | ✓ | |
| sales.view_branch, sales.return, sales.void | ✓ | ✓ | ✓ | | |
| transfers.request / dispatch / receive | ✓ | ✓ | ✓ | | ✓ |
| transfers.approve | ✓ | ✓ | ✓ | | |
| reports.view, reports.financial, audit.view | ✓ | ✓ | ✓ | | |
| staff.manage | ✓ | ✓ (own branches) | ✓ (own branch) | | |
| roles.manage, branches.manage, settings.manage, import.run | ✓ | | | | |

The discount limits are starting defaults (decision D8); each company edits them.

### Safety rules (enforced in the database, not just the UI)

1. **Owner role is locked**: it can't be edited, deleted or emptied. A company always keeps at least one active Owner.
2. **No privilege escalation**: a user can only create a role, or assign a role to someone, if that role's permissions are a subset of their own, its scope is no wider than their own, and its max discount is no higher than their own.
3. **Branch fence**: a user can only assign branches they themselves have. A Branch Manager can add a Salesperson to their own branch only.
4. **Can't manage someone above you**: you can't edit a user whose current role has permissions you lack (an Area Manager can't touch the Owner).
5. **Can't edit yourself**: your own role and branches are changed by someone else.
6. **Scope matches branches**: a one-branch role has exactly one branch, a several-branch role at least one, an all-branches role none (it covers all).
7. Every role, permission and assignment change is written to `audit_logs`.

### Admin screens

- `/settings/roles`:
  - List of roles with staff counts.
  - Create/edit: name, description, branch scope, max discount %, and permission checkboxes grouped by module. Sensitive permissions (costs, financial reports, staff, roles) are flagged.
  - The Owner role is read-only. A role can only be deleted when no one is assigned to it.
- `/settings/staff`:
  - List of staff (name, email, role, branches, active).
  - Invite: email, name, role, branches.
  - Edit: role, branches, active.
  - Pickers only offer roles and branches the current user is allowed to give.
- Who sees them: anyone with `roles.manage` sees Roles; anyone with `staff.manage` sees Staff, limited to people in their own branches.

## Environments (already provisioned)

| | Dev | Prod |
|---|---|---|
| Git branch | `dev` + PR previews | `main` |
| Supabase project | `phone-retail-os-dev` (`flpgjmqaafmfntixvmcr`, ap-south-1) | `phone-retail-os-prod` (`wowauwwobpqrrsqjjroh`, ap-south-1) |
| Vercel | project `phone-retail-os`: Preview + Development env | Production env |
| Local | Supabase CLI local stack (Docker) for tests; `.env.local` → dev project | — |

Promotion rule: code and migrations land on `dev` first, are verified on the dev project, then merge to `main`. Migrations reach prod only through CI on `main`, never from a laptop.

## Domain boundaries

One Next.js app. Each domain owns its folder in `src/domains/<name>/` (server queries, server actions, Zod schemas, components) and its migrations. Domains call each other's **exported functions**, never each other's tables directly from TS. All stock/money mutations happen inside PostgreSQL RPCs; TS only validates input and calls them.

| Domain | Owns | Key RPCs |
|---|---|---|
| `org` | organizations (tenant companies), branches, profiles, permissions, roles, role_permissions, staff_branches, audit_logs, settings | `save_role`, `delete_role`, `assign_staff`, `register_company` |
| `catalog` | brands, product_models, product_variants, product_identifiers, device_tacs, branch_prices, spec sources | `upsert_identifier_mapping` |
| `lookup` | identifier normalization/classification, local resolution, external provider adapters + cache | none (reads catalog; writes mappings via catalog) |
| `inventory` | branch_inventory, device_units, device_identifiers, inventory_movements, stock_adjustments, purchase_receipts(+items), suppliers, cost tables | `receive_stock`, `adjust_stock`, `record_opening_balance` |
| `assistant` | scoring weights config, recommendation + comparison rules (read-only over catalog/inventory) | `recommend_phones` (SQL hard filters) |
| `sales` | sales, sale_items, payments, returns | `complete_sale`, `process_return`, `void_sale` |
| `transfers` | stock_transfers(+items) | `request_transfer`, `approve_transfer`, `dispatch_transfer`, `receive_transfer`, `cancel_transfer` |
| `reporting` | reporting views/materialized summaries (read-only) | none |
| `import` | Excel staging tables, column mapping, preview, commit via inventory RPCs | `commit_import_batch` |

## Route structure (App Router)

Branch is part of the URL so every server component knows the active branch without client state; RLS still enforces access.

```
/login
/signup                             new company sign-up: creates the company and its owner account
/select-branch                      owner only: pick a branch (employees go straight to their own branch)
/b/[branchCode]                     branch home (today's sales, low stock, pending transfers)
/b/[branchCode]/inventory           stock list (filters: brand, SKU, status)
/b/[branchCode]/inventory/receive   receiving sessions list → /receive/[receiptId] scan + review + commit
/b/[branchCode]/inventory/adjust    counts and corrections (reason required)
/b/[branchCode]/inventory/movements ledger view
/b/[branchCode]/devices/[deviceId]  single device history (restricted)
/b/[branchCode]/catalog             models/variants; /catalog/[modelId]
/b/[branchCode]/assistant           budget + usage → ranked in-stock phones
/b/[branchCode]/compare?skus=a,b,c  side-by-side comparison
/b/[branchCode]/pos                 cart → payment → confirm
/b/[branchCode]/sales               history; /sales/[saleId] receipt, return, void
/b/[branchCode]/transfers           list; /transfers/new; /transfers/[transferId]
/central                            Business Central: company-wide dashboards (owner); managers see their own branch
/settings/staff                     staff list, invite, assign role + branches (`staff.manage`)
/settings/roles                     roles and their permissions (`roles.manage`)
/settings                           company, branches, tax, payment methods (`settings.manage`, `branches.manage`)
/settings/import                    Excel import: upload → map → preview → commit
```

## Database design (refined from blueprint §11)

Conventions:
- Every tenant table has `organization_id uuid not null`. Parents expose `unique (organization_id, id)`; children reference them with **composite FKs** `(organization_id, x_id)`, so a cross-organization reference is impossible at the constraint level, not just via RLS.
- IDs `uuid default gen_random_uuid()`. Timestamps `timestamptz default now()` (stored UTC). Business date = `(created_at at time zone 'Asia/Dubai')::date`.
- Money `numeric(12,2)`; rates `numeric(6,4)`; quantities `integer` with `check (>= 0)` on balances.
- Device identifiers are `text`, normalized (digits only for IMEI), never numbers.
- Enums: `branch_scope` (`SINGLE`,`MULTIPLE`,`ALL`), `tracking_method` (`SERIALIZED`,`QUANTITY`), `device_status` (`IN_STOCK`,`RESERVED`,`IN_TRANSIT`,`SOLD`,`QUARANTINE`,`DAMAGED`,`WRITTEN_OFF`), `identifier_type` (`IMEI`,`SERIAL`,`GTIN`,`MODEL_NUMBER`,`INTERNAL`), `movement_type` (`OPENING`,`RECEIPT`,`SALE`,`RETURN`,`VOID`,`TRANSFER_OUT`,`TRANSFER_IN`,`ADJUSTMENT`).

Key tables beyond the blueprint list:
- `permissions (key, module, label, description, is_sensitive)`: global, seeded by migration, read-only.
- `roles (id, organization_id, name, description, branch_scope, max_discount_pct, is_owner_role)`: per company. `branch_scope` enum `SINGLE | MULTIPLE | ALL`.
- `role_permissions (organization_id, role_id, permission_key)`.
- `profiles (id, organization_id, full_name, role_id null, is_active)`: `role_id null` = invited but not yet assigned.
- `staff_branches (organization_id, user_id, branch_id)`: which branches a person works in. Replaces the blueprint's `branch_memberships`. Composite FKs stop assignments to another company's branch.
- Roles, role_permissions, profiles and staff_branches are written **only** through `save_role`, `delete_role` and `assign_staff`, which enforce the safety rules above.
- `branch_inventory (organization_id, branch_id, variant_id, on_hand, reserved, in_transit_out)`: unique `(branch_id, variant_id)`; `check (reserved <= on_hand)`. Available = `on_hand - reserved`. Maintained for **both** tracking methods (serialized rows mirror device counts).
- `device_identifiers (organization_id, device_unit_id, type, value)`: unique `(organization_id, type, value)`. Two IMEIs → two rows → one `device_units` row.
- `inventory_movements`: append-only. `UPDATE`/`DELETE` revoked and blocked by trigger. Columns: `movement_type, branch_id, variant_id, device_unit_id null, qty_delta, ref_type, ref_id, actor_id, reason, created_at`.
- **Cost isolation**: acquisition costs live in separate tables (`device_unit_costs`, `inventory_costs` (weighted average per branch/variant), `sale_item_costs`) whose RLS only admits roles allowed to see costs. This keeps `select *` on operational tables safe for salespeople and keeps costs out of their API responses.
- Idempotency: every document table written by an RPC has `idempotency_key text` with `unique (organization_id, idempotency_key)`. RPC returns the existing document if the key exists **with the same payload hash**; errors if the payload differs.
- `audit_logs (organization_id, actor_id, action, entity_type, entity_id, reason, before jsonb, after jsonb, created_at)`: written by RPCs, insert-only.

## RLS and authorization strategy

- Helper functions in a non-exposed schema `app`, `security definer`, `set search_path = ''`, `stable`:
  - `app.current_org_id() → uuid` (from `profiles`)
  - `app.my_permissions() → text[]`
  - `app.my_branch_ids() → uuid[]` (all company branches for an all-branches role)
  - `app.has_permission(branch_id uuid, permission text) → boolean`: active user, role has the permission, and the branch is within their scope. **Every** branch-scoped policy and RPC uses this.
  - `app.has_permission_anywhere(permission text) → boolean`: for company-level actions (catalog, roles, settings).
- Every tenant table: RLS on, `select` policy `organization_id = app.current_org_id()` plus branch check where the row is branch-scoped.
- Clients get **no** `insert/update/delete` grants on stock, ledger, sales, payments, transfers, cost tables. Writes go through `public` RPCs that are `security definer`, `set search_path = ''`, re-check with `app.has_permission`, lock rows `for update`, and write document + balance + ledger + audit in one transaction.
- Catalog and settings tables: direct writes allowed for owner/manager via RLS `with check`.
- Service-role key is used only by server code for admin tasks (inviting users, import jobs), never in client bundles.

## Migration sequence

| # | Migration | Phase |
|---|---|---|
| 0001 | extensions, enums, `app` schema, organizations, branches, permissions, roles, profiles, staff_branches, audit_logs, permission helpers, default roles | 1 |
| 0002 | `save_role`, `delete_role`, `assign_staff` RPCs with the safety rules | 1 |
| 0003 | catalog tables + RLS | 1 |
| 0004 | inventory tables, cost tables, ledger append-only trigger | 1 |
| 0005 | `adjust_stock` RPC (pattern-setting), stock_adjustments, reconciliation check | 1 |
| 0006 | suppliers, purchase_receipts(+items), `receive_stock` | 2 |
| 0007 | lookup cache + `upsert_identifier_mapping` | 2 |
| 0008 | assistant weights config + `recommend_phones` | 3 |
| 0009 | org tax/discount/payment settings, sales, sale_items, payments, `complete_sale` | 4 |
| 0010 | returns, `process_return`, `void_sale` | 4 |
| 0011 | transfers + transfer RPCs | 5 |
| 0012 | reporting views | 6 |
| 0013 | import staging, `record_opening_balance`, `commit_import_batch` | 6 |

## Testing strategy

- **Vitest** (pure TS): identifier normalization/IMEI Luhn, scan classification, VAT/money math, scoring, Zod schemas.
- **pgTAP** via `supabase test db` against the local stack: constraints, RLS per role, RPC behavior, ledger/balance reconciliation.
- **Node DB integration** (Vitest + `pg`, local stack): concurrency (two sessions racing for the last unit) and idempotent retries.
- **Playwright**: the blueprint §16 acceptance scenarios end to end on seeded data.
- CI (GitHub Actions): lint, typecheck, Vitest on every push; local Supabase stack + pgTAP + integration on PRs to `dev`/`main`; `supabase db push` to dev on merge to `dev`, to prod on merge to `main` (environment approval required).

## Phases

1. **Foundation**: scaffold, CI, local Supabase + test harness, migrations 0001–0005 (including roles and permissions), auth + branch selection shell, Roles and Staff admin screens with invites, seed data, migration promotion pipeline. *Exit: an employee logs in and sees only their own branch, an owner sees all of their company's branches and nothing of another company, and an `adjust_stock` race on the last unit can't oversell.*
2. **Inventory**: identifier lib, scanning input (keyboard wedge + `@zxing/browser` camera), local lookup, receiving sessions, duplicate protection, movement history, adjustments UI. *Exit: blueprint §16 scenarios 1–3.*
3. **Sales assistance**: verified specs with source/date, `recommend_phones`, deterministic scoring, comparison rules. *Exit: §16 scenarios 4–5.*
4. **POS**: org settings (VAT rate, discount limits per role, payment methods), cart, discounts with server-side limits, VAT math, split payments, receipts, returns/voids. *Exit: §16 scenario 6.*
5. **Multi-branch**: reservations, transfer workflow, partial receipts, discrepancies. *Exit: §16 scenario 7.*
6. **Management + rollout**: Business Central reports, company sign-up (`/signup`, `register_company`, creates the company + default roles + Owner), Excel import with opening balances, reconciliation checks, security tests, load test, outage procedure. *Exit: §16 scenario 8 + pilot sign-off.*
7. **Subscriptions**: plans, billing, trial/expiry handling, plan limits (e.g. number of branches or staff) enforced server-side. *Exit: a new company can sign up, pay, and is blocked cleanly when its subscription lapses.*
8. **Back office**: catalog management (models, SKUs, prices, branch prices, specs, archiving), company settings (VAT, payment methods and fees), device history, audit log viewer. *Exit: a shop can run its first week without SQL or Excel imports for day-to-day changes.* Plan: [phase-8-back-office](superpowers/plans/2026-11-30-phase-8-back-office.md).
9. **Production go-live**: promote to production with approval, Supabase Pro and Vercel Pro, SMTP sender, sign-up captcha, error monitoring, restore drill, load test, first platform admin. *Exit: blueprint §16 scenario 8 and pilot sign-off on production.*

## Decision log

| ID | Decision | Status |
|---|---|---|
| A1 | One Vercel project with Production (`main`) and Preview (`dev`) environments instead of two Vercel projects | Done |
| A2 | Supabase region ap-south-1 (Mumbai): closest available to UAE | Done |
| A3 | Branch in URL (`/b/[branchCode]`) instead of a session cookie | Proposed |
| A4 | Costs stored in separate RLS-protected tables, not column grants | Proposed |
| A5 | Composite `(organization_id, id)` FKs for tenant isolation | Proposed |
| A6 | Supabase CLI migrations + pgTAP; no ORM (per blueprint §2) | Proposed |
| A7 | Multi-company SaaS in one shared database per environment; tenant = `organizations` | Confirmed by owner 2026-11-30 |
| A8 | Every user belongs to one company and has one role. Roles are per-company data (permissions + branch scope + max discount), editable by the company admin. Default roles: Owner, Area Manager, Branch Manager, Salesperson, Stock Clerk. Replaces the blueprint's fixed roles and `branch_memberships` | Confirmed by owner 2026-11-30 |
| D1 | **Costing method for quantity stock**: weighted average assumed (blueprint leaves weighted average vs FIFO open) | Needs owner/accountant |
| D2 | **Login method**: email + password. Company owners sign up their company themselves (Phase 6); employees are invited by their owner, no employee self-signup | Done (Phase 6b; email confirmation required) |
| D4 | Cost visibility is the `costs.view` permission. Stock Clerks don't have it by default: they can type supplier costs into a receipt but can't browse costs, stock value or margins | Resolved by A8 |
| D5 | Rounding: VAT computed per sale line, half-up to 2 dp, invoice total = sum of lines | Needs accountant |
| D6 | **Subscriptions**: manual invoicing first; Starter AED 199 (1 branch, 5 staff), Growth 499 (5/25), Business 999 (unlimited), excl. VAT; 14-day Growth trial; full block on lapse | Decided by owner 2026-11-30 (Phase 7) |
| D7 | Regional managers are a several-branch role (Area Manager) assigned to chosen branches; no separate `areas` table | Resolved by A8 |
| D8 | Default permission matrix and discount limits (20% / 15% / 5%) | Confirmed by owner 2026-11-30 |

## Risks to resolve before production

- **Supabase free plan**: no daily backups, and free projects pause after ~1 week of inactivity. The blueprint prefers Pro for prod. Upgrade before real data.
- **Vercel Hobby** is non-commercial only. Upgrade to Pro before client use.
- **CI needs DB credentials**: the projects were created via API; reset each database password in the Supabase dashboard and store each project's session-pooler connection string as `SUPABASE_DB_URL` in its GitHub environment (`dev`, `production`). Deliberately no Supabase personal access token: it would reach every project in the account.
- **Invite emails**: Supabase's built-in email sender is heavily rate-limited (a few emails per hour). Configure custom SMTP (e.g. Resend) before inviting real staff.
- **Supabase free-tier slot**: `hris-capstone` was paused to make room for prod.
