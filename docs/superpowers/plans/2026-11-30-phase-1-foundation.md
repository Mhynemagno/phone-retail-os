# Phase 1: Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A deployable multi-company (SaaS) Next.js + Supabase skeleton with company-defined roles and permissions, where each user sees only the branches their role and assignment allow, admins manage roles and staff without being able to escalate privileges, and stock can only change through a locked, idempotent, ledgered RPC.

**Architecture:** Modular monolith (Next.js App Router) over Supabase Postgres. Tenant isolation via composite `(organization_id, id)` FKs plus RLS. Authorization is one function, `app.has_permission(branch, permission)`, backed by per-company roles. All stock writes, and all role and staff changes, go through `security definer` RPCs that check permissions and write audit rows in the same transaction. Migrations are developed against the local Supabase stack and promoted dev → prod by CI only.

**Tech Stack:** Next.js (App Router, TypeScript strict), Tailwind CSS, shadcn/ui, lucide-react, React Hook Form, Zod, `@supabase/ssr`, `@supabase/supabase-js`, Supabase CLI, pgTAP, Vitest, `pg`, Playwright, GitHub Actions, Vercel.

**Spec:** [PROJECT_BLUEPRINT.md](../../../PROJECT_BLUEPRINT.md) and [IMPLEMENTATION_ROADMAP.md](../../IMPLEMENTATION_ROADMAP.md). The roadmap's "Tenancy model" and "Roles and permissions" sections (permission catalog, default role matrix, safety rules 1–7) are normative for Tasks 3, 4, 8 and 9. Read both.

## Global Constraints

- Stack per blueprint §2: no Prisma, no separate API server, no Redis/Kubernetes/vector DB.
- The Supabase secret/service-role key never appears in client code or any `NEXT_PUBLIC_*` variable.
- Multi-company SaaS: every tenant-owned table has `organization_id uuid not null`, RLS enabled, and composite FKs to its tenant parents. No query may return another company's rows.
- A user belongs to exactly one company and has at most one role (`profiles.role_id`). Branch access = role's `branch_scope` + `staff_branches` rows. Roles, role permissions, profiles' role and staff_branches are written **only** by `save_role`, `delete_role`, `assign_staff`.
- Authorization checks use `app.has_permission(branch_id, 'perm.key')` or `app.has_permission_anywhere('perm.key')`. Never check role names.
- Permission keys are exactly those in the roadmap's permission catalog, defined once in migration 0001 and mirrored in `src/domains/org/permissions.ts`.
- Device and product identifiers are stored as `text`; leading zeros preserved.
- Money columns `numeric(12,2)`; average costs `numeric(12,4)`; percentages `numeric(5,2)`. Stock quantities are integers with `check (>= 0)` on balances.
- Timestamps `timestamptz` (UTC). Business dates use `Asia/Dubai`.
- Clients have no `insert/update/delete` grants on `roles`, `role_permissions`, `staff_branches`, `branch_inventory`, `device_units`, `device_identifiers`, `inventory_movements`, `stock_adjustments`, cost tables, or `audit_logs`.
- RPCs: `security definer`, `set search_path = ''`, fully schema-qualified references, permissions re-checked inside.
- RPC errors are raised with `errcode = 'P0001'` and one of these exact messages: `forbidden`, `invalid_input`, `insufficient_stock`, `idempotency_key_reused`, `tracking_method_mismatch`, `not_found`, `last_owner`, `role_in_use`.
- Seed data is fictional. Seeds run locally only (`supabase db reset`), never against remote projects.
- Remote migrations are applied only by the CI workflow in Task 10. No `supabase db push` from a laptop.

## Review Focus

1. **Privilege escalation through the admin screens**: an Area Manager granting a role with `roles.manage` or `costs.view` they lack, assigning a branch outside their own, editing the Owner, or editing themselves. Each must raise `forbidden`. Tests in Task 4 and Task 9.
2. **Last owner removed or deactivated**: must raise `last_owner`, so the company can't lock itself out. Test in Task 4.
3. **Role edited while people hold it**: removing a permission takes effect on those users' next request, and switching a role from several branches to one branch while someone holds 2 branches is rejected with `invalid_input`. Test in Task 4.
4. **Another company's IDs passed to any RPC** (branch, role, variant or user UUIDs from company B) must raise `forbidden`/`not_found` and write nothing. Tests in Tasks 4 and 7.
5. **Identifiers with leading zeros** (GTIN `0194253401230`, IMEI `012345678901237`) round-trip unchanged. Tests in Tasks 5 and 6.

---

### Task 1: App scaffold and CI

**Files:**
- Create: Next.js app at repo root (`src/app/*`, `package.json`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `postcss.config.mjs`)
- Create: `components.json` (shadcn), `src/components/ui/*` (button, input, label, card, checkbox, select, table, dialog, badge, radio-group)
- Create: `vitest.config.ts`, `src/lib/env.ts`, `src/lib/env.test.ts`
- Create: `.github/workflows/ci.yml`
- Modify: `.gitignore` (merge Next.js entries with existing ones)

**Interfaces:**
- Produces: `npm run lint`, `npm run typecheck` (`tsc --noEmit`), `npm test` (Vitest), `npm run dev`, `npm run build`.
- Produces `src/lib/env.ts`:
  - `publicEnv: { NEXT_PUBLIC_SUPABASE_URL: string; NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: string }`, Zod-parsed; throws a readable error naming the missing var.
  - `serverEnv()` returning `{ SUPABASE_SECRET_KEY: string }`, guarded by `import 'server-only'`.

- [ ] **Step 1: Scaffold.** `npx create-next-app@latest . --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm --yes`. If it refuses because of existing files, scaffold into an empty temp dir and move everything except `.git` into the repo, keeping `PROJECT_BLUEPRINT.md`, `docs/`, `.env.example`, `.env.local`, and the existing `.gitignore` lines.
- [ ] **Step 2: Add dependencies.**
  - `npm i @supabase/supabase-js @supabase/ssr zod react-hook-form @hookform/resolvers lucide-react server-only`
  - `npm i -D vitest vite-tsconfig-paths supabase pg @types/pg @playwright/test`
  - `npx shadcn@latest init -d`, then `npx shadcn@latest add button input label card checkbox select table dialog badge radio-group`
- [ ] **Step 3: Write the failing test** `src/lib/env.test.ts`:
  - `parsePublicEnv({})` throws an error whose message contains `NEXT_PUBLIC_SUPABASE_URL`.
  - `parsePublicEnv({ NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' })` returns both values.
  - `parsePublicEnv({ NEXT_PUBLIC_SUPABASE_URL: 'not-a-url', ... })` throws.
- [ ] **Step 4: Run** `npm test`. Expected: FAIL (`parsePublicEnv` not defined).
- [ ] **Step 5: Implement** `parsePublicEnv(source: Record<string, string | undefined>)` and `publicEnv`, using explicit `process.env.X` property access so Next inlines them. Add the `typecheck` and `test` (`vitest run`) scripts.
- [ ] **Step 6: Run** `npm run lint && npm run typecheck && npm test && npm run build`. Expected: all pass.
- [ ] **Step 7: CI.** `.github/workflows/ci.yml`: on `push` and `pull_request`, Node 24, `npm ci`, lint, typecheck, test. (The DB job is added in Task 2.)
- [ ] **Step 8: Commit and push to `dev`.** `git add -A && git commit -m "chore: scaffold Next.js app with lint, typecheck, vitest, CI"`, then `git push`. Expected: GitHub Actions green and a Vercel Preview deployment that builds.

---

### Task 2: Local Supabase stack and DB test harness

**Files:**
- Create: `supabase/config.toml` (via `npx supabase init`)
- Create: `supabase/seeds/00_test_helpers.sql`
- Create: `supabase/tests/database/000_harness.test.sql`
- Create: `tests/db/client.ts`
- Modify: `supabase/config.toml` (`project_id = "phone-retail-os"`, `[db.seed] sql_paths = ["./seeds/*.sql"]`, `[auth] enable_signup = false`)
- Modify: `package.json` scripts, `.github/workflows/ci.yml`

**Interfaces:**
- Produces SQL helpers in schema `tests` (local only, from the seed):
  - `tests.create_user(p_email text, p_org uuid default null) returns uuid`: inserts into `auth.users` (with `raw_app_meta_data.organization_id = p_org` when given) and returns the id.
  - `tests.authenticate_as(p_user uuid) returns void`: `set_config('role','authenticated',true)` and `set_config('request.jwt.claims', json_build_object('sub',p_user,'role','authenticated')::text, true)`.
  - `tests.clear_authentication() returns void`.
- Produces `tests/db/client.ts`:
  - `withUser<T>(userId: string, fn: (c: pg.PoolClient) => Promise<T>): Promise<T>`: runs in its own transaction with the same claims as above.
  - `adminQuery(sql: string, params?: unknown[])`.
  - Connects to `postgresql://postgres:postgres@127.0.0.1:54322/postgres`.
- Produces scripts:
  - `db:start` (`supabase start`)
  - `db:reset` (`supabase db reset`)
  - `test:db` (`supabase test db`)
  - `test:int` (`vitest run --dir tests/db`)
  - `db:types` (`supabase gen types typescript --local > src/types/database.ts`)

- [ ] **Step 1:** With Docker Desktop running, run `npx supabase init`, then `npm run db:start`. Expected: the local API is on `127.0.0.1:54321` and the DB on `54322`.
- [ ] **Step 2: Write the failing test** `000_harness.test.sql`:
  - `has_extension('pgtap')`.
  - `tests.create_user('a@test.local')` returns non-null.
  - After `tests.authenticate_as(uid)`, `auth.uid()` equals `uid`.
- [ ] **Step 3: Run** `npm run test:db`. Expected: FAIL (schema `tests` missing).
- [ ] **Step 4: Implement** `supabase/seeds/00_test_helpers.sql` (`create extension if not exists pgtap with schema extensions;` plus the helpers).
- [ ] **Step 5: Run** `npm run db:reset && npm run test:db`. Expected: PASS.
- [ ] **Step 6: CI DB job.** Add job `db` to `ci.yml`: `supabase/setup-cli@v1`, `supabase start`, `supabase test db`, `npm run test:int`. Runs on pull requests to `dev` and `main`.
- [ ] **Step 7: Commit.** `git commit -m "chore: local supabase stack and pgTAP harness"`

---

### Task 3: Migration 0001: companies, branches, roles, permissions

**Files:**
- Create: `supabase/migrations/<ts>_0001_tenancy_rbac.sql`
- Test: `supabase/tests/database/010_tenancy_rbac.test.sql`
- Create: `src/domains/org/permissions.ts`, `src/domains/org/permissions.test.ts`

**Interfaces:**
- Produces enum `public.branch_scope` (`SINGLE`,`MULTIPLE`,`ALL`).
- Produces tables:
  - `organizations(id, name, currency char(3) default 'AED', timezone text default 'Asia/Dubai', created_at)`
  - `branches(id, organization_id, code text, name, is_active bool default true, created_at)`, `unique(organization_id, code)`, `unique(organization_id, id)`
  - `permissions(key text pk, module text, label text, description text, is_sensitive bool)`: global, seeded by this migration with exactly the roadmap's catalog keys. `is_sensitive` is true for `costs.view`, `reports.financial`, `staff.manage`, `roles.manage`, `branches.manage`, `settings.manage`, `import.run`, `audit.view`.
  - `roles(id, organization_id, name text, description text, branch_scope branch_scope not null, max_discount_pct numeric(5,2) not null default 0 check (between 0 and 100), is_owner_role bool not null default false, created_at, updated_at)`, `unique(organization_id, lower(name))`, `unique(organization_id, id)`, partial unique `(organization_id) where is_owner_role`
  - `role_permissions(organization_id, role_id, permission_key → permissions)`, `pk(role_id, permission_key)`, composite FK `(organization_id, role_id) → roles`
  - `profiles(id uuid pk → auth.users on delete cascade, organization_id, full_name text, email text, role_id uuid null, is_active bool default true, created_at)`, `unique(organization_id, id)`, composite FK `(organization_id, role_id) → roles`
  - `staff_branches(organization_id, user_id, branch_id)`, `pk(user_id, branch_id)`, composite FKs to `profiles` and `branches`
  - `audit_logs(id bigint identity, organization_id, actor_id, action text, entity_type text, entity_id uuid, reason text, before jsonb, after jsonb, created_at)`
- Produces `app.create_default_roles(p_org uuid) returns void`: inserts the five default roles with exactly the roadmap's default matrix (scope, max discount, permissions).
- Produces trigger `app.handle_new_user` on `auth.users` insert: creates a `profiles` row (`role_id null`) from `raw_app_meta_data->>'organization_id'` and `->>'full_name'`, plus the email. Creates nothing if `organization_id` is absent.
- Produces helpers (schema `app`, `security definer`, `stable`, `set search_path = ''`, execute granted to `authenticated`):
  - `app.current_org_id() returns uuid`: null if there is no active profile.
  - `app.my_permissions() returns text[]`: empty if inactive or `role_id` is null.
  - `app.my_branch_ids() returns uuid[]`: all active branches of the company for `ALL` scope; otherwise the `staff_branches` rows.
  - `app.has_permission(p_branch_id uuid, p_permission text) returns boolean`: `p_permission = any(my_permissions())` and `p_branch_id = any(my_branch_ids())`.
  - `app.has_permission_anywhere(p_permission text) returns boolean`
  - `app.is_owner() returns boolean`: the caller's role is the owner role.
- RLS (select only; all writes come in Task 4):
  - `organizations`: own company.
  - `branches`: `id = any(app.my_branch_ids())`.
  - `permissions`: everyone authenticated.
  - `roles`, `role_permissions`: own company.
  - `profiles`: self; or `has_permission_anywhere('staff.manage')` and (the caller's scope is `ALL`, or the target shares a branch with the caller, or the target is unassigned and the caller's scope is `ALL`).
  - `staff_branches`: rows of visible profiles.
  - `audit_logs`: `has_permission_anywhere('audit.view')`, limited to rows whose `entity_id` is within the caller's branches or company-level rows for `ALL` scope. (Simplification allowed: `ALL`-scope only in Phase 1. Note it in a `shortcut:` comment.)
- Produces `src/domains/org/permissions.ts`: `export const PERMISSIONS = [...] as const`, `type Permission = typeof PERMISSIONS[number]`, `PERMISSION_GROUPS: Array<{ module: string; keys: Permission[] }>`.

- [ ] **Step 1: Write the failing unit test** `permissions.test.ts`:
  - `PERMISSIONS` has no duplicates.
  - Every key matches `/^[a-z]+\.[a-z_]+$/`.
  - The union of the keys in `PERMISSION_GROUPS` equals `PERMISSIONS`.
- [ ] **Step 2: Write the failing pgTAP test** `010_tenancy_rbac.test.sql`. Fixture (as postgres): company A with branches A1, A2, A3; company B with branch B1. Run `app.create_default_roles` for both. Users and assignments:
  - ownerA: Owner role.
  - areaA: Area Manager, branches A1 and A2.
  - mgrA1: Branch Manager, A1.
  - salesA1: Salesperson, A1.
  - clerkA3: Stock Clerk, A3.
  - unassignedA: no role.
  - ownerB: Owner role, company B.
  - salesB1: Salesperson, B1.

  Assertions:
  - The `permissions` count equals the roadmap catalog count.
  - Company A has 5 roles, with names Owner, Area Manager, Branch Manager, Salesperson, Stock Clerk.
  - The Salesperson role has exactly {`inventory.view`,`assistant.use`,`sales.create`,`sales.discount`} and `max_discount_pct = 5`.
  - Branch visibility, `select count(*) from branches`:
    - ownerA sees 3.
    - areaA sees 2 (A1, A2); `has_permission(A3,'inventory.view')` is false.
    - salesA1 sees 1.
    - unassignedA sees 0, without an error.
    - salesB1 sees 0 of company A's branches.
  - Permission checks:
    - salesA1: `has_permission(A1,'sales.create')` is true; `(A1,'costs.view')` is false; `(A2,'sales.create')` is false.
    - mgrA1: `has_permission_anywhere('roles.manage')` is false. ownerA: true.
  - Profile visibility:
    - salesA1 sees 1 profile (self).
    - mgrA1 sees profiles sharing A1 (mgrA1, salesA1, areaA) and not clerkA3.
    - ownerA sees all 6 company A profiles and none of company B.
  - Direct writes are denied:
    - As ownerA, `insert into roles …` throws `42501`.
    - As ownerA, `update profiles set role_id = …` throws `42501`.
  - Constraints and triggers:
    - A second owner role in one company throws `23505`.
    - As postgres, `insert into staff_branches (A, salesA1, B1)` throws `23503`.
    - An auth user without `organization_id` gets no profile.
    - After `update profiles set is_active = false` for salesA1, `has_permission(A1,'sales.create')` is false.
- [ ] **Step 3: Run** `npm test && npm run test:db`. Expected: FAIL.
- [ ] **Step 4: Implement** the migration and `permissions.ts`. Revoke `all` on schema `app` from `public` and `anon`.
- [ ] **Step 5: Run** `npm run db:reset && npm test && npm run test:db`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(db): companies, branches, per-company roles and permissions"`

---

### Task 4: Migration 0002: role and staff management RPCs

**Files:**
- Create: `supabase/migrations/<ts>_0002_rbac_rpcs.sql`
- Test: `supabase/tests/database/015_rbac_rpcs.test.sql`

**Interfaces:**
- Consumes: Task 3 tables and helpers.
- Produces `public.save_role(p_role_id uuid, p_name text, p_description text, p_branch_scope public.branch_scope, p_max_discount_pct numeric, p_permissions text[]) returns uuid`. `p_role_id null` means create. Requires `has_permission_anywhere('roles.manage')`. Rejects with `forbidden` when:
  - the target is the owner role;
  - `p_permissions` is not a subset of `my_permissions()`;
  - the scope is wider than the caller's (`ALL` > `MULTIPLE` > `SINGLE`);
  - `p_max_discount_pct` is above the caller's;
  - the role belongs to another company.

  Rejects with `invalid_input` when the name is blank, a key is unknown, or narrowing the scope would leave a holder with more branches than the new scope allows. Replaces `role_permissions` wholesale. Writes `audit_logs` (`action 'save_role'`, before/after including permissions).
- Produces `public.delete_role(p_role_id uuid) returns void`: requires `roles.manage`. The owner role raises `forbidden`; a role with any profile assigned raises `role_in_use`. Writes audit.
- Produces `public.assign_staff(p_user_id uuid, p_role_id uuid, p_branch_ids uuid[], p_is_active boolean) returns void`. Requires `has_permission_anywhere('staff.manage')`. Rejects with `forbidden` when:
  - `p_user_id` is the caller;
  - the target is not in the caller's company;
  - the target's **current** role's permissions are not a subset of the caller's;
  - the new role's permissions are not a subset of the caller's, its scope is wider than the caller's, or it is the owner role and the caller isn't an owner;
  - any `p_branch_ids` entry is not in `my_branch_ids()`;
  - (for non-`ALL` callers) the target currently has branches outside the caller's branches.

  Rejects with `invalid_input` when the branch count doesn't fit the scope: `SINGLE` = 1, `MULTIPLE` ≥ 1, `ALL` = 0 (pass `'{}'`).

  Rejects with `last_owner` when the change would leave the company with no active owner.

  `p_role_id null` unassigns (clears branches). Replaces the target's `staff_branches` wholesale. Writes audit (`action 'assign_staff'`, before/after role and branches).

- [ ] **Step 1: Write the failing test** `015_rbac_rpcs.test.sql` (Task 3 fixture):
  - **Custom role.** As ownerA, `save_role(null,'Cashier','',SINGLE,3,'{inventory.view,sales.create}')` returns an id. Then `assign_staff(unassignedA, cashier, '{A2}', true)` succeeds, and unassignedA now sees exactly branch A2 and has `has_permission(A2,'sales.create')`.
  - **The user's example.** As ownerA, `assign_staff(areaA, AreaManager, '{A1}', true)` succeeds; areaA now sees only A1.
  - **Escalation blocked.** As areaA (after re-assigning A1 and A2):
    - `save_role(…'{costs.view,roles.manage}')` raises `forbidden` (areaA lacks `roles.manage`).
    - `assign_staff(clerkA3, …)` raises `forbidden` (the target is outside areaA's branches).
    - `assign_staff(salesA1, SalespersonRole, '{A3}', true)` raises `forbidden` (A3 is not areaA's).
    - `assign_staff(ownerA, …)` raises `forbidden`.
    - `assign_staff(areaA, …)` raises `forbidden` (self).
  - **Allowed within the fence.** As mgrA1: `assign_staff(salesA1, SalespersonRole, '{A1}', true)` succeeds. `assign_staff(salesA1, AreaManagerRole, '{A1}', true)` raises `forbidden` (wider scope than mgrA1's).
  - **Scope/branch count.** As ownerA:
    - Salesperson with `'{A1,A2}'` raises `invalid_input`.
    - Area Manager with `'{}'` raises `invalid_input`.
    - Owner with `'{A1}'` raises `invalid_input`.
  - **Last owner.** Self-edit is forbidden, and only an active owner can change another owner, so the RPC can't remove the last owner. The trigger is the backstop. Test both:
    - With owners P and Q both active, P deactivates Q: succeeds.
    - P (now the only active owner) calling `assign_staff(P, …)` raises `forbidden`.
    - As postgres (bypassing RPCs), `update profiles set is_active = false` on P raises `last_owner`, as does `update profiles set role_id = <Salesperson>` on P.
  - **Role edits.**
    - `delete_role(SalespersonRole)` while salesA1 holds it raises `role_in_use`.
    - `delete_role(OwnerRole)` raises `forbidden`.
    - `save_role(AreaManagerRole …, SINGLE, …)` while areaA holds 2 branches raises `invalid_input`.
    - `save_role(SalespersonRole …)` removing `sales.discount`, then as salesA1, `has_permission(A1,'sales.discount')` is false.
  - **Cross-company.** As ownerA:
    - `assign_staff(salesB1, …)` raises `forbidden`.
    - `assign_staff(salesA1, <company B role id>, …)` raises `forbidden`.
    - `save_role(<company B role id>, …)` raises `forbidden`.
    - No rows changed in company B.
  - **Audit.** Each successful call above wrote exactly one `audit_logs` row.
- [ ] **Step 2: Run** `npm run test:db`. Expected: FAIL.
- [ ] **Step 3: Implement** the migration, including the `last_owner` constraint trigger on `profiles` (`after update or delete`, deferred) for direct-SQL safety.
- [ ] **Step 4: Run** `npm run db:reset && npm run test:db`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(db): save_role, delete_role, assign_staff with escalation guards"`

---

### Task 5: Migration 0003: catalog

**Files:**
- Create: `supabase/migrations/<ts>_0003_catalog.sql`
- Test: `supabase/tests/database/020_catalog.test.sql`

**Interfaces:**
- Consumes: `app.current_org_id()`, `app.has_permission_anywhere()`, `app.has_permission()`.
- Produces enums `tracking_method` (`SERIALIZED`,`QUANTITY`) and `identifier_type` (`IMEI`,`SERIAL`,`GTIN`,`MODEL_NUMBER`,`INTERNAL`).
- Produces tables:
  - `brands(id, organization_id, name)`, unique `(organization_id, lower(name))`
  - `product_models(id, organization_id, brand_id, name, release_year int, specs jsonb default '{}', spec_source text, spec_verified_at timestamptz)`
  - `product_variants(id, organization_id, model_id, sku text, ram_gb int, storage_gb int, color text, region text, condition text default 'NEW', tracking_method not null, default_price numeric(12,2) check (>= 0), spec_overrides jsonb default '{}', is_active bool default true)`, unique `(organization_id, sku)`
  - `product_identifiers(id, organization_id, model_id null, variant_id null, type identifier_type, value text)`, `check (model_id is not null or variant_id is not null)`, unique `(organization_id, type, value)`
  - `device_tacs(organization_id, tac text check (tac ~ '^\d{8}$'), model_id)`, `pk(organization_id, tac)`
  - `branch_prices(organization_id, branch_id, variant_id, price numeric(12,2) check (>= 0))`, `pk(branch_id, variant_id)`
  - All with composite FKs and `unique(organization_id, id)` on parents.
- RLS:
  - Select: anyone in the company.
  - Insert/update: `has_permission_anywhere('catalog.manage')`.
  - `branch_prices` insert/update additionally needs `has_permission(branch_id,'catalog.manage')`.
  - No deletes (deactivate via `is_active`).

- [ ] **Step 1: Write the failing test** `020_catalog.test.sql` (Task 3 fixture):
  - salesA1 inserting into `product_variants` is rejected by RLS (`42501`).
  - mgrA1 can insert a brand, a model and a variant. mgrA1 setting a `branch_prices` row for A2 is rejected.
  - A duplicate SKU in the same company throws `23505`. The same SKU in company B succeeds.
  - TAC `'3567A901'` throws `23514`.
  - GTIN `'0194253401230'` round-trips unchanged.
  - salesB1 sees 0 of company A's variants.
  - A variant pointing at company B's model throws `23503`.
- [ ] **Step 2: Run** `npm run test:db`. Expected: FAIL.
- [ ] **Step 3: Implement** the migration.
- [ ] **Step 4: Run** `npm run db:reset && npm run test:db`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(db): catalog models, variants, identifiers, TACs, branch prices"`

---

### Task 6: Migration 0004: inventory tables and ledger

**Files:**
- Create: `supabase/migrations/<ts>_0004_inventory.sql`
- Test: `supabase/tests/database/030_inventory.test.sql`

**Interfaces:**
- Consumes: catalog tables and the `app.*` helpers.
- Produces enums:
  - `device_status` (`IN_STOCK`,`RESERVED`,`IN_TRANSIT`,`SOLD`,`QUARANTINE`,`DAMAGED`,`WRITTEN_OFF`)
  - `movement_type` (`OPENING`,`RECEIPT`,`SALE`,`RETURN`,`VOID`,`TRANSFER_OUT`,`TRANSFER_IN`,`ADJUSTMENT`)
- Produces tables:
  - `branch_inventory(id, organization_id, branch_id, variant_id, on_hand int default 0 check (>= 0), reserved int default 0 check (>= 0), in_transit_out int default 0 check (>= 0), updated_at)`, `check (reserved <= on_hand)`, unique `(branch_id, variant_id)`
  - `inventory_costs(branch_inventory_id pk, organization_id, avg_unit_cost numeric(12,4) check (>= 0))`
  - `device_units(id, organization_id, variant_id, branch_id, status device_status default 'IN_STOCK', created_at)`
  - `device_unit_costs(device_unit_id pk, organization_id, acquisition_cost numeric(12,2) check (>= 0))`
  - `device_identifiers(id, organization_id, device_unit_id, type identifier_type check (type in ('IMEI','SERIAL','INTERNAL')), value text)`, unique `(organization_id, type, value)`, `check (type <> 'IMEI' or value ~ '^\d{15}$')`
  - `inventory_movements(id bigint identity, organization_id, branch_id, variant_id, device_unit_id null, movement_type, qty_delta int check (<> 0), ref_type text not null, ref_id uuid not null, actor_id uuid not null, reason text, created_at)`
- Produces trigger `app.forbid_mutation()`: `before update or delete` on `inventory_movements` and `audit_logs`; raises `append_only`.
- Grants/RLS: `authenticated` gets `select` only.
  - Operational tables need `has_permission(branch_id,'inventory.view')`.
  - Cost tables need `has_permission(<row's branch>,'costs.view')`.

- [ ] **Step 1: Write the failing test** `030_inventory.test.sql`:
  - As postgres: `on_hand = -1` throws `23514`; `reserved = 2, on_hand = 1` throws `23514`.
  - The same IMEI on two devices in different branches of one company throws `23505`.
  - Two different IMEIs on one `device_units` row succeed (one device).
  - IMEI `'012345678901237'` round-trips unchanged. IMEI `'12345'` throws `23514`.
  - `update`/`delete` on `inventory_movements` throws `append_only`.
  - As mgrA1: `insert into branch_inventory …` throws `42501`.
  - As salesA1: `select count(*) from device_unit_costs` = 0 (rows exist). As mgrA1: > 0. As clerkA3: 0 for A3's costs (no `costs.view`).
  - As salesA1: rows from A2's `branch_inventory` are not visible. As areaA: A1 and A2 rows are visible, A3's are not.
- [ ] **Step 2: Run** `npm run test:db`. Expected: FAIL.
- [ ] **Step 3: Implement** the migration.
- [ ] **Step 4: Run** `npm run db:reset && npm run test:db`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(db): inventory balances, devices, identifiers, append-only ledger, cost isolation"`

---

### Task 7: Migration 0005: `adjust_stock` RPC (pattern-setting)

**Files:**
- Create: `supabase/migrations/<ts>_0005_adjust_stock.sql`
- Test: `supabase/tests/database/040_adjust_stock.test.sql`
- Test: `tests/db/adjust-stock-concurrency.test.ts`
- Create: `src/types/database.ts` (generated), `src/lib/rpc-errors.ts`, `src/lib/rpc-errors.test.ts`

**Interfaces:**
- Produces table `stock_adjustments(id, organization_id, branch_id, variant_id, qty_delta int, reason text, idempotency_key text, payload_hash text, actor_id, created_at)`, unique `(organization_id, idempotency_key)`. Select needs `has_permission(branch_id,'inventory.view')`; no client writes.
- Produces `public.adjust_stock(p_branch_id uuid, p_variant_id uuid, p_qty_delta int, p_reason text, p_idempotency_key text) returns uuid`. Behavior, in order:
  1. `app.has_permission(p_branch_id,'inventory.adjust')`, else `forbidden`. A variant from another company also yields `forbidden`.
  2. `p_qty_delta <> 0`, `length(trim(p_reason)) >= 3`, and the key is 8–100 chars, else `invalid_input`.
  3. `payload_hash = md5(concat_ws('|', p_branch_id, p_variant_id, p_qty_delta, p_reason))`. An existing key with the same hash returns the existing id; a different hash raises `idempotency_key_reused`.
  4. The variant must be `QUANTITY`, else `tracking_method_mismatch`.
  5. `insert … on conflict do nothing` the `branch_inventory` row, then `select … for update`. If `on_hand + p_qty_delta < reserved`, raise `insufficient_stock`.
  6. Update `on_hand`; insert `stock_adjustments`, an `inventory_movements` row (`ADJUSTMENT`, `ref_type 'stock_adjustment'`) and an `audit_logs` row. Return the id.
- Produces `app.inventory_reconciliation_issues() returns table(branch_id uuid, variant_id uuid, on_hand int, ledger_sum bigint)`.
- Produces `src/lib/rpc-errors.ts`:
  - `type RpcErrorCode = 'forbidden' | 'invalid_input' | 'insufficient_stock' | 'idempotency_key_reused' | 'tracking_method_mismatch' | 'not_found' | 'last_owner' | 'role_in_use'`
  - `toRpcError(e: { message?: string } | null): { code: RpcErrorCode | 'unknown'; message: string }`, with user-facing English messages. `last_owner` gives "The company must keep at least one active Owner."

- [ ] **Step 1: Write the failing pgTAP test** `040_adjust_stock.test.sql`:
  - As clerkA3 on A3: `adjust_stock(A3, v, 5, 'count correction', 'key-00000001')` returns a uuid; `on_hand` = 5; one ADJUSTMENT movement; one audit row.
  - An identical retry returns the same uuid; `on_hand` is still 5; still one movement.
  - Same key with delta 6 raises `idempotency_key_reused`.
  - Delta −6 raises `insufficient_stock`; `on_hand` is unchanged.
  - Reason `'x'` or delta 0 raises `invalid_input`.
  - As salesA1 on A1 raises `forbidden` (no `inventory.adjust`). As clerkA3 on A1 raises `forbidden` (wrong branch). As areaA on A1 succeeds; on A3 raises `forbidden`.
  - With company B's variant id: `forbidden`, nothing written.
  - A `SERIALIZED` variant raises `tracking_method_mismatch`.
  - After ownerA removes `inventory.adjust` from the Stock Clerk role via `save_role`, clerkA3's call raises `forbidden`.
  - `app.inventory_reconciliation_issues()` returns 0 rows.
- [ ] **Step 2: Write the failing concurrency test** `adjust-stock-concurrency.test.ts`:
  - Fixture: `on_hand` = 1 for a QUANTITY variant at A1, and two users with `inventory.adjust` on A1.
  - Run two `withUser` calls under `Promise.allSettled`, each `adjust_stock(A1, v, -1, 'sold offline', <distinct key>)`.
  - Expect exactly 1 fulfilled and 1 `insufficient_stock`; final `on_hand` = 0; reconciliation returns 0 rows.
- [ ] **Step 3: Write the failing unit test** `rpc-errors.test.ts`:
  - `toRpcError({ message: 'insufficient_stock' }).code === 'insufficient_stock'`
  - `toRpcError({ message: 'last_owner' }).message` mentions "Owner"
  - `toRpcError({ message: 'boom' }).code === 'unknown'`
  - `toRpcError(null).code === 'unknown'`
- [ ] **Step 4: Run** `npm run test:db && npm run test:int && npm test`. Expected: all three FAIL.
- [ ] **Step 5: Implement** the migration and `rpc-errors.ts`, then run `npm run db:types`.
- [ ] **Step 6: Run** `npm run db:reset && npm run test:db && npm run test:int && npm test`. Expected: PASS.
- [ ] **Step 7: Commit.** `git commit -m "feat(db): adjust_stock RPC with locking, idempotency, ledger, audit"`

---

### Task 8: Auth, branch selection, permission-aware shell, demo seed

**Files:**
- Create: `src/lib/supabase/server.ts`, `src/lib/supabase/client.ts`, `src/lib/supabase/admin.ts` (secret key, `server-only`), `src/proxy.ts` (Next ≥ 16; use `src/middleware.ts` on older)
- Create: `src/app/login/page.tsx`, `src/app/login/actions.ts`
- Create: `src/app/select-branch/page.tsx`
- Create: `src/app/b/[branchCode]/layout.tsx`, `page.tsx`, `not-found.tsx`
- Create: `src/domains/org/session.ts`, `src/domains/org/nav.ts`, `src/domains/org/nav.test.ts`
- Create: `supabase/seeds/10_demo.sql`
- Create: `playwright.config.ts`, `tests/e2e/auth.spec.ts`

**Interfaces:**
- Consumes: Tasks 3–7, `publicEnv`/`serverEnv`, `Permission` from `permissions.ts`.
- Produces `src/domains/org/session.ts`:
  - `getSessionContext(): Promise<{ userId: string; fullName: string; company: { id: string; name: string }; role: { id: string; name: string; scope: 'SINGLE' | 'MULTIPLE' | 'ALL'; maxDiscountPct: number } | null; permissions: Permission[]; branches: Array<{ id: string; code: string; name: string }> } | null>`. It calls the `app.my_permissions()` and `app.my_branch_ids()` RPC wrappers (expose them as `public.my_access()` returning `{permissions, branch_ids}` if `app` isn't exposed to PostgREST). Wrap it in React `cache()` per request.
  - `getBranchByCode(code: string)`: the branch from `branches` under RLS, or `null`.
- Produces `src/domains/org/nav.ts`: `navFor(permissions: Permission[]): Array<{ href: string; label: string }>`. Each item declares the permission it needs:
  - Home: none
  - Inventory: `inventory.view`
  - Receive: `inventory.receive`
  - Adjust: `inventory.adjust`
  - Assistant: `assistant.use`
  - POS: `sales.create`
  - Sales: `sales.create` or `sales.view_branch`
  - Transfers: any `transfers.*`
  - Reports: `reports.view`
  - Staff (`/settings/staff`): `staff.manage`
  - Roles (`/settings/roles`): `roles.manage`

  Nav is a convenience only; RLS and RPCs enforce access.
- Proxy refreshes the session; unauthenticated requests to anything except `/login` redirect to `/login`.
- Login: email + password `signInWithPassword` (decision D2), then redirect to `/select-branch`.
- `/select-branch`:
  - Zero branches: "You haven't been assigned to a branch yet. Ask your manager to assign you." with sign-out.
  - One branch: redirect to `/b/<code>`.
  - More: list.
- `/b/[branchCode]` layout: `notFound()` when the branch isn't visible. The header shows the company, branch, the user's role name, a branch switcher when they have more than one branch, and `navFor(permissions)`.
- Seed `10_demo.sql` (fictional; two companies; default roles via `app.create_default_roles`). Users are created with `crypt(<demo password>, gen_salt('bf'))` plus `auth.identities` rows, all using one demo password defined at the top of the file.
  - Company 1, "Demo Mobiles LLC", with branches `DXB-01` Deira, `DXB-02` Al Barsha, `SHJ-01` Sharjah:
    - `owner@demo.test`: Owner
    - `area.dubai@demo.test`: Area Manager, DXB-01 and DXB-02
    - `manager.deira@demo.test`: Branch Manager, DXB-01
    - `sales.deira@demo.test`: Salesperson, DXB-01
    - `clerk.barsha@demo.test`: Stock Clerk, DXB-02
    - `sales.sharjah@demo.test`: Salesperson, SHJ-01
    - `new.hire@demo.test`: unassigned
    - Catalog: 3 brands, 4 models, 6 variants (Samsung `SERIALIZED`, Xiaomi `QUANTITY`).
  - Company 2, "Second Phones Trading", with branch `DXB-01` Karama:
    - `owner@second.test`: Owner
    - `sales@second.test`: Salesperson, DXB-01

- [ ] **Step 1: Write the failing unit test** `nav.test.ts`:
  - `navFor(['inventory.view','assistant.use','sales.create','sales.discount'])` includes `/pos` and excludes `/inventory/adjust`, `/settings/staff`, `/settings/roles`.
  - Stock Clerk's default permissions include `/inventory/receive` and exclude `/pos`.
  - `navFor([])` is exactly `[Home]`.
- [ ] **Step 2: Write the failing e2e test** `auth.spec.ts` (local stack, seeded):
  - Logged out, `/b/DXB-01` redirects to `/login`.
  - `sales.deira` lands on `/b/DXB-01`; `/b/DXB-02` shows the 404 page; the nav has POS and no Staff/Roles.
  - `area.dubai` sees exactly DXB-01 and DXB-02 on `/select-branch`; `/b/SHJ-01` shows 404; the nav shows Staff and not Roles.
  - `owner@demo.test` sees all 3 branches; the nav shows Staff and Roles. `owner@second.test` sees exactly 1 (Karama).
  - `sales@second.test` on `/b/DXB-01` sees "Karama", not "Deira".
  - `new.hire` sees the not-assigned message with no error overlay.
  - Moved mid-session: as `manager.deira` on `/b/DXB-01`, re-assign them to DXB-02 via `adminQuery` calling `assign_staff` as the owner. Reloading `/b/DXB-01` shows 404.
- [ ] **Step 3: Run** `npm test && npx playwright test`. Expected: FAIL.
- [ ] **Step 4: Implement.** The login form uses shadcn components with React Hook Form + Zod.
- [ ] **Step 5: Run** `npm run db:reset && npm test && npx playwright test && npm run build`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(app): login, branch selection, permission-aware shell, demo seed"`

---

### Task 9: Admin screens: Roles and Staff (with invites)

**Files:**
- Create: `src/app/settings/layout.tsx` (sidebar: Staff if `staff.manage`, Roles if `roles.manage`; 404 if neither)
- Create: `src/app/settings/roles/page.tsx`, `src/app/settings/roles/[roleId]/page.tsx`, `src/app/settings/roles/new/page.tsx`
- Create: `src/app/settings/staff/page.tsx`, `src/app/settings/staff/[userId]/page.tsx`, `src/app/settings/staff/invite/page.tsx`
- Create: `src/domains/org/roles/actions.ts`, `src/domains/org/roles/schema.ts`, `src/domains/org/roles/role-form.tsx`, `src/domains/org/roles/schema.test.ts`
- Create: `src/domains/org/staff/actions.ts`, `src/domains/org/staff/schema.ts`, `src/domains/org/staff/staff-form.tsx`, `src/domains/org/staff/assignable.ts`, `src/domains/org/staff/assignable.test.ts`
- Test: `tests/e2e/admin.spec.ts`

**Interfaces:**
- Consumes: `save_role`, `delete_role`, `assign_staff` (Task 4), `getSessionContext` (Task 8), `PERMISSION_GROUPS` (Task 3), `toRpcError` (Task 7), `src/lib/supabase/admin.ts` (Task 8).
- Produces `src/domains/org/roles/schema.ts`: `roleInput` (Zod): `name` 1–50 chars trimmed; `description` ≤ 200; `branchScope` enum; `maxDiscountPct` 0–100; `permissions: Permission[]`.
- Produces `src/domains/org/staff/assignable.ts`, mirroring the DB rules for the UI only:
  - `assignableRoles(me: SessionContext, roles: RoleWithPermissions[]): RoleWithPermissions[]`: keeps roles whose permissions ⊆ mine, whose scope is ≤ mine, and which are not the owner role unless I'm an owner.
  - `assignableBranches(me: SessionContext): Branch[]`: `me.branches`.
- Produces server actions, each validating with Zod, calling the RPC with the user's session client, and returning `{ ok: true } | { ok: false, error: string }` via `toRpcError`:
  - `saveRoleAction(roleId: string | null, input)`
  - `deleteRoleAction(roleId)`
  - `assignStaffAction(userId, { roleId, branchIds, isActive })`
  - `inviteStaffAction({ email, fullName, roleId, branchIds })`: checks `staff.manage` via `getSessionContext`, calls `admin.auth.admin.inviteUserByEmail(email, { data: { full_name }, redirectTo: <origin>/login })`, sets `app_metadata.organization_id` via `admin.auth.admin.updateUserById`, then calls `assign_staff` **as the inviting user** so all safety rules apply. If `assign_staff` fails, it deletes the just-created auth user.
- UI behavior:
  - **Roles list:** name, scope, number of permissions, staff count, and a lock icon on Owner.
  - **Role form:** permission checkboxes grouped by `PERMISSION_GROUPS`, sensitive ones marked with a badge. Permissions the current user lacks are disabled with a tooltip "You don't have this permission". Scope options wider than the user's are disabled. Owner role is read-only.
  - **Staff list:** name, email, role, branches, active.
  - **Staff edit/invite:** role select from `assignableRoles`. Branch picker from `assignableBranches`: a single select for `SINGLE`, multi-select for `MULTIPLE`, hidden for `ALL`.

- [ ] **Step 1: Write the failing unit tests.**
  - `schema.test.ts`: a blank name fails; `maxDiscountPct: 101` fails; an unknown permission key fails.
  - `assignable.test.ts`: for an Area Manager context, `assignableRoles` excludes Owner and any role with `roles.manage`, and includes Salesperson and Branch Manager. For a Branch Manager, it excludes Area Manager (wider scope).
- [ ] **Step 2: Write the failing e2e test** `admin.spec.ts` (seeded):
  - **Custom role (the owner's example).** As `owner@demo.test`, create role "Cashier" (one branch, 3% discount, permissions: inventory.view, sales.create, sales.discount). Assign `new.hire` to Cashier at DXB-02. Log in as `new.hire`: lands on `/b/DXB-02`, the nav shows POS and not Inventory adjust, and `/b/DXB-01` shows 404.
  - **Area manager limited to the first branch.** As owner, edit `area.dubai` to branches = [DXB-01] only. Log in as `area.dubai`: `/select-branch` redirects straight to `/b/DXB-01`, and `/b/DXB-02` shows 404.
  - **Fence in the UI.** As `area.dubai` on `/settings/staff`: the list shows only DXB-01 staff; the role select doesn't offer Owner; the branch picker doesn't offer SHJ-01; `/settings/roles` shows 404.
  - **Escalation via a crafted request.** As `manager.deira`, call `assignStaffAction` directly (bypassing the UI) to give `sales.deira` the Area Manager role: the action returns the `forbidden` message and nothing changes.
  - **Invite.** As `manager.deira`, invite `new.sales@demo.test` as Salesperson at DXB-01: they appear in the staff list as Salesperson, DXB-01. Read the invite email from Supabase's local mail catcher at `http://127.0.0.1:54324`.
  - **Owner lock.** On `/settings/roles/<owner role>`, all inputs are disabled and there's no delete button.
- [ ] **Step 3: Run** `npm test && npx playwright test tests/e2e/admin.spec.ts`. Expected: FAIL.
- [ ] **Step 4: Implement** the files listed above.
- [ ] **Step 5: Run** `npm run db:reset && npm test && npx playwright test && npm run build`. Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat(app): roles and staff admin with invites and escalation-safe assignment"`

---

### Task 10: Migration promotion pipeline (dev → prod)

**Files:**
- Create: `.github/workflows/db-deploy.yml`
- Create: `docs/RUNBOOK.md` (local setup, env vars, how migrations are promoted, how to roll forward a bad migration, how to bootstrap a company's first Owner on a remote environment until `/signup` exists in Phase 6)
- Modify: `.github/workflows/ci.yml` (generated-types drift check)

**Interfaces:**
- Consumes: GitHub environments `dev` and `production`, each with one secret `SUPABASE_DB_URL`: that project's **session pooler** connection string (IPv4; GitHub runners have no IPv6) with the password filled in. No Supabase personal access token: it would grant access to every project in the account, while a DB URL only reaches its own database. `production` requires reviewer approval. Vercel needs `SUPABASE_SECRET_KEY` per environment for invites.

- [ ] **Step 1:** `db-deploy.yml`: on `push` to `dev`, use environment `dev`; on `push` to `main`, use `production`. Steps: checkout, `supabase/setup-cli@v1`, `supabase db push --db-url "$SUPABASE_DB_URL"` (no seed). Concurrency group per environment, `cancel-in-progress: false`.
- [ ] **Step 2:** Add the types drift check to the CI `db` job: `npm run db:types && git diff --exit-code src/types/database.ts`.
- [ ] **Step 3:** Write `docs/RUNBOOK.md`.
- [ ] **Step 4: Verify.** Push to `dev`. Expected: `db-deploy` succeeds; Supabase MCP `list_migrations` on dev shows 0001–0005; `get_advisors` (security) on dev reports no RLS-disabled tables and no mutable `search_path` warnings.
- [ ] **Step 5: Commit.** `git commit -m "ci: promote migrations to dev and prod via GitHub environments"`
- [ ] **Step 6: Promote.** Open a PR `dev` → `main`. After merge and approval, `db-deploy` applies to prod. Verify `list_migrations` on prod and that the Vercel Production deploy is green. **Requires the user's explicit go-ahead.**

---

## Out of scope for Phase 1

Company self sign-up and default-roles bootstrap UI (`/signup`, Phase 6), subscriptions and plan limits (Phase 7), receiving and scanning (Phase 2), serialized stock adjustments (Phase 2), opening balances/import (Phase 6), tax and payment-method settings (Phase 4; the discount limit already lives on the role), audit log viewer UI (Phase 6).
