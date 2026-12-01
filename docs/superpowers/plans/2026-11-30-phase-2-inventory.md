# Phase 2: Inventory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (chosen) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff receive stock by scanning (USB/Bluetooth keyboard scanner, phone camera, or typing), with duplicate protection and local-first identifier lookup. They can see their branch's stock and movement history, and can correct quantity stock with a reason.

**Architecture:** Same pattern as Phase 1:
- Receiving is a **draft document** (`purchase_receipts` + lines) that never touches stock.
- One `commit_receipt` RPC turns it into devices, balances, ledger movements and an audit row atomically.
- Identifier lookup is a single SQL function (local catalog only; external providers come later, see blueprint §17).
- The UI reads in Server Components; scanning screens are Client Components calling server actions.

**Tech Stack:** Phase 1 stack, plus `@zxing/browser` (camera scanning).

**Spec:**
- [PROJECT_BLUEPRINT.md](../../../PROJECT_BLUEPRINT.md) §3, §4, §5 and §16 scenarios 1–3.
- [IMPLEMENTATION_ROADMAP.md](../../IMPLEMENTATION_ROADMAP.md).
- Phase 1 plan Global Constraints still apply.

## Global Constraints

- All Phase 1 Global Constraints.
- Draft scans never change `branch_inventory`, `device_units` or the ledger. Only `commit_receipt` does.
- A dual-SIM phone is **one** `device_units` row with two IMEI `device_identifiers` rows.
- An IMEI must be 15 digits and pass the Luhn check, enforced both in TS and in SQL (`app.imei_valid`).
- No external lookup provider in this phase. Unknown identifiers are resolved by a person choosing the product, which saves a local mapping.
- New RPC error codes, added to `rpc-errors.ts`:
  - `duplicate_identifier`: already in stock, or already in this draft.
  - `invalid_identifier`
  - `receipt_not_draft`
  - `missing_cost`
- Weighted-average costing for QUANTITY stock (decision D1). Serialized devices keep their own acquisition cost.
- Supplier is stored as free text on the receipt (`supplier_name`) in this phase.

## Review Focus

1. **Same IMEI scanned twice** (in one draft, or already in stock in another branch): rejected with `duplicate_identifier`, nothing added. Tests in Tasks 2 and 5.
2. **Camera reading the same barcode on consecutive frames**: counted once. Deliberate repeated scans from the keyboard scanner are each counted. Test in Task 1.
3. **Two receipts committing the same IMEI concurrently**: exactly one succeeds. Test in Task 2.
4. **Retrying `commit_receipt`** after a successful commit: stock is unchanged and the same receipt id is returned. Test in Task 2.
5. **A TAC matching several variants** (e.g. Galaxy A16 4/128 vs 6/128): the user must choose, never auto-picks. Tests in Tasks 3 and 5.

---

### Task 1: Identifier and scan-gate library

**Files:** `src/domains/lookup/identifiers.ts` (+ `.test.ts`), `src/domains/lookup/scan-gate.ts` (+ `.test.ts`), `tests/support/imei.ts`

**Interfaces (produces):**
- `normalizeScan(raw: string): string`
  - Trims the input and removes ASCII control characters.
  - If what remains is only digits plus spaces or dashes, it removes the spaces and dashes.
  - Otherwise it returns the trimmed value unchanged.
- `luhnValid(digits: string): boolean`
- `classifyIdentifier(raw: string): { kind: "IMEI"; value: string; tac: string } | { kind: "GTIN"; value: string } | { kind: "TEXT"; value: string }`
  - IMEI: 15 digits that pass Luhn.
  - GTIN: 8, 12, 13 or 14 digits.
  - TEXT: anything else, upper-cased.
- `createScanGate(windowMs = 1500): { accept(code: string, source: "camera" | "keyboard", now?: number): boolean }`
  - A camera repeat of the same code within the window is rejected.
  - Keyboard scans are always accepted.
- `tests/support/imei.ts`: `makeImei(tac8: string, serial6: string): string` appends the Luhn check digit.

- [ ] **Step 1: Write the failing tests.**
  - `luhnValid('490154203237518')` is true; `'490154203237519'` is false.
  - `classifyIdentifier(' 49-0154-2032-37518 ')` returns IMEI with tac `'49015420'`.
  - `'012345678901237'` keeps its leading zero (it's Luhn-valid).
  - `'4901542032375'` (13 digits) is GTIN.
  - `'0194253401230'` stays a GTIN with its leading zero.
  - `'sm-a165f'` returns TEXT `'SM-A165F'`.
  - Scan gate:
    - The camera code `'X'` at t=0 is accepted.
    - The camera `'X'` at t=500 is rejected.
    - The camera `'X'` at t=2000 is accepted.
    - The keyboard `'X'` twice at t=0 is accepted both times.
    - The camera `'Y'` at t=100 is accepted.
- [ ] **Step 2:** `npm test`. Expected: FAIL (modules missing).
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(lookup): identifier classification and scan gate`.

### Task 2: Migration 0008: receiving

**Files:** `supabase/migrations/<ts>_0008_receiving.sql`, `supabase/tests/database/060_receiving.test.sql`, `tests/db/receive-concurrency.test.ts`, `src/lib/rpc-errors.ts` (new codes, with tests)

**Interfaces (produces):**
- Enum `receipt_status` (`DRAFT`, `COMMITTED`, `CANCELLED`).
- Tables:
  - `purchase_receipts(id, organization_id, branch_id, supplier_name text, reference text, status default 'DRAFT', created_by, created_at, committed_at, committed_by, idempotency_key text null)`, `unique(organization_id, idempotency_key)`.
  - `purchase_receipt_lines(id, organization_id, receipt_id, variant_id, quantity int > 0, unit_cost numeric(12,2) null check >= 0, created_at)`.
  - `purchase_receipt_line_identifiers(organization_id, receipt_id, line_id, type identifier_type check in ('IMEI','SERIAL'), value)`, `unique(receipt_id, type, value)`, same IMEI checks as `device_identifiers`.
  - All composite-FK'd. RLS select: `app.has_permission(<receipt branch>, 'inventory.receive')`. No client writes.
- `app.imei_valid(text) returns boolean` (15 digits + Luhn). `device_identifiers` and receipt identifiers get `check (type <> 'IMEI' or app.imei_valid(value))`.
- RPCs. Every one checks `inventory.receive` on the receipt's branch, and the variant's company.
  - `create_receipt(p_branch_id uuid, p_supplier_name text, p_reference text) returns uuid`
  - `add_receipt_item(p_receipt_id uuid, p_variant_id uuid, p_identifiers text[], p_unit_cost numeric) returns uuid`
    - **SERIALIZED:** `p_identifiers` has 1–2 IMEIs, or 1 serial. It creates a line with quantity 1. Each IMEI must pass `app.imei_valid` (else `invalid_identifier`) and must not exist in `device_identifiers` for the company or in this draft (else `duplicate_identifier`).
    - **QUANTITY:** `p_identifiers` is empty. It adds 1 to the existing line for the same variant and cost, or creates one.
    - Returns the line id. Needs `DRAFT` status (else `receipt_not_draft`).
  - `add_receipt_identifier(p_line_id uuid, p_identifier text) returns void`: adds the 2nd IMEI to a serialized line, with the same checks; a maximum of 2 IMEIs per line.
  - `set_receipt_line(p_line_id uuid, p_quantity int, p_unit_cost numeric) returns void`
    - The quantity can only change on QUANTITY lines.
    - A quantity of 0 deletes the line.
  - `remove_receipt_line(p_line_id uuid) returns void`
  - `cancel_receipt(p_receipt_id uuid) returns void`
  - `commit_receipt(p_receipt_id uuid, p_idempotency_key text) returns uuid`
    - Locks the receipt `for update`. If it's already `COMMITTED` with the same key, it returns the id.
    - Requires at least 1 line and every line costed (else `missing_cost`).
    - **Per SERIALIZED line:** inserts `device_units` (`IN_STOCK`, branch), `device_identifiers`, `device_unit_costs`, a `RECEIPT` movement (+1, `device_unit_id`) and `branch_inventory.on_hand + 1`.
    - **Per QUANTITY line:** locks `branch_inventory` and updates `inventory_costs.avg_unit_cost` by weighted average, `(on_hand*avg + qty*cost)/(on_hand+qty)` rounded to 4 dp. Then `on_hand + qty` and a `RECEIPT` movement (+qty).
    - Ends with status `COMMITTED`, `committed_at`/`by`, and one `audit_logs` row.
    - A unique violation on `device_identifiers` (concurrent commit) maps to `duplicate_identifier`.

- [ ] **Step 1: Write the failing pgTAP test** `060_receiving.test.sql`. It uses `rbac_fixture` + `inventory_fixture` (SER = SERIALIZED, QTY = QUANTITY) and IMEIs generated with a SQL helper `tests.imei(tac, serial6)` added to the test helpers seed.
  - **Scenario 1:** clerkA3 creates a receipt at A3 and adds SER with IMEI X at cost 520. Before commit, A3's SER `on_hand` is unchanged. After commit it is +1, there's one new `device_units` row and one RECEIPT movement. A new draft that adds IMEI X raises `duplicate_identifier`; adding X twice to one draft also raises it.
  - **Scenario 2:** add SER with `[imei1, imei2]` and commit. Result: 1 device with 2 identifiers, `on_hand` +1. `add_receipt_identifier` with a third IMEI raises `invalid_input`.
  - **Scenario 3:** three `add_receipt_item(QTY, '{}', 200)` calls give one line with quantity 3. QTY on_hand is 10 at an average of 210. After commit, on_hand is 13 and avg_unit_cost is `(10*210+3*200)/13 = 207.6923`.
  - **Validation:**
    - An IMEI failing Luhn raises `invalid_identifier`.
    - Committing an empty receipt raises `invalid_input`.
    - A line with a null cost raises `missing_cost`.
    - Adding to a committed receipt raises `receipt_not_draft`.
    - Committing twice with the same key returns the same id, with no further change.
  - **Permissions:**
    - salesA1 (no `inventory.receive`) gets `forbidden`.
    - clerkA3 on A1 gets `forbidden`.
    - A company B variant gets `forbidden`.
    - salesA1 sees 0 receipt rows.
  - **Reconciliation:** `inventory_reconciliation_issues()` is empty for company A.
- [ ] **Step 2: Write the failing concurrency test.** Two drafts in the same branch hold the same new IMEI, and both are committed concurrently. Exactly one succeeds; the other is rejected with `duplicate_identifier`.
- [ ] **Step 3:** Add the error codes to `rpc-errors.ts` with one unit test each.
- [ ] **Step 4:** Run. Expected: FAIL.
- [ ] **Step 5:** Implement the migration.
- [ ] **Step 6:** `npm run db:reset && npm run test:db && npm run test:int && npm test && npm run db:types`. Expected: PASS.
- [ ] **Step 7:** Commit `feat(db): receiving drafts and atomic commit_receipt`.

### Task 3: Migration 0009: identifier lookup and mapping

**Files:** `supabase/migrations/<ts>_0009_lookup.sql`, `supabase/tests/database/070_lookup.test.sql`, `supabase/seeds/10_demo.sql` (TACs and GTINs)

**Interfaces (produces):**
- `public.lookup_identifier(p_value text) returns jsonb`. The input is already normalized by `normalizeScan`. Results are scoped to the caller's company and RLS-safe (definer, `org = app.current_org_id()`). Shapes:
  - `{"match":"device","device_id","variant_id","branch_id","status"}`: the IMEI or serial already exists (the branch is only revealed if the caller may view it, otherwise `null`).
  - `{"match":"variant","variant_id","via":"GTIN|MODEL_NUMBER|INTERNAL|TAC"}`: exactly one variant.
  - `{"match":"model","model_id","variant_ids":[...],"via":"TAC|MODEL_NUMBER"}`: several variants; the user must choose.
  - `{"match":"none","kind":"IMEI|GTIN|TEXT"}`
  - IMEIs are classified in SQL the same way as in TS: 15 digits plus Luhn, then the TAC is the first 8 digits.
- `public.map_identifier(p_type identifier_type, p_value text, p_variant_id uuid, p_model_id uuid) returns void`
  - Saves a local mapping: `TAC` → `device_tacs(model)`; `GTIN`, `MODEL_NUMBER` or `INTERNAL` → `product_identifiers`.
  - Requires `inventory.receive` or `catalog.manage` anywhere in the company.
  - Duplicates raise `duplicate_identifier`, and the target must belong to the caller's company.
  - Audited.
- `identifier_type` gains `TAC` via `alter type ... add value` (in its own migration statement before use).
- Demo seed additions:
  - TAC `35012345` → Galaxy A16 (2 variants, so ambiguous).
  - TAC `35098765` → Galaxy S24 (1 variant).
  - GTIN `6941812712345` → `RM-14C-4-128-BLK`.
  - GTIN `6941812798765` → `RM-14C-8-256-GRN`.

- [ ] **Step 1: Write the failing test** `070_lookup.test.sql`:
  - A GTIN resolves to its variant.
  - An IMEI whose TAC maps to a model with 2 variants returns `match=model` with 2 ids.
  - An IMEI with an unmapped TAC returns `match=none, kind=IMEI`.
  - An existing device's IMEI returns `match=device`. The branch is null for salesB1 (who sees `none`, because it's another company).
  - `map_identifier('GTIN', …)` by clerkA3 then resolves.
  - salesA1 (no receive or catalog permission) gets `forbidden`.
  - Mapping a value that's already mapped raises `duplicate_identifier`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement and seed.
- [ ] **Step 4:** Reset, `test:db`, `db:types`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(db): local-first identifier lookup and mapping`.

### Task 4: Stock list and movement history

**Files:**
- `src/domains/inventory/queries.ts`
- `src/app/b/[branchCode]/inventory/page.tsx`
- `src/app/b/[branchCode]/inventory/movements/page.tsx`
- `tests/e2e/inventory.spec.ts` (first tests)

**Interfaces (produces):**
- `getBranchStock(branchId): Promise<Array<{ variantId, sku, brand, model, ram, storage, color, tracking, onHand, reserved, available }>>`, with zero-stock variants excluded.
- `getMovements(branchId, limit=100)`: the newest first, with actor name and reason.
- Both pages call `notFound()` without `inventory.view` in that branch.

- [ ] **Step 1: Failing e2e test.**
  - `sales.deira` sees "Stock" with a table (demo seed adds opening stock via `adjust_stock`-equivalent OPENING movements for Redmi at DXB-01: 12 units).
  - `sales.deira` opening `/b/DXB-01/inventory/movements` sees the OPENING row.
  - `owner@second.test` doesn't see company 1's SKUs.
- [ ] **Step 2:** Implement. The demo seed gains opening stock: `branch_inventory` + `inventory_costs` + OPENING movements for both Redmi variants at DXB-01 (12 and 5) and at DXB-02 (4 and 0).
- [ ] **Step 3:** e2e PASS, then commit.

### Task 5: Receiving screen with scanner

**Files:**
- `src/app/b/[branchCode]/inventory/receive/page.tsx` (list and "New receiving session")
- `src/app/b/[branchCode]/inventory/receive/[receiptId]/page.tsx`
- `src/domains/inventory/receiving/actions.ts`
- `src/domains/inventory/receiving/scan-input.tsx`: a keyboard-wedge input with autofocus that commits on Enter, plus a "Use camera" button that lazily loads `@zxing/browser`, both feeding the `createScanGate`.
- `src/domains/inventory/receiving/receipt-editor.tsx`
- `tests/e2e/receiving.spec.ts`

**Behavior:**
- Each scan runs `normalizeScan` → `lookup_identifier`:
  - `device`: an error toast, "Already in stock (IMEI …)", with an error tone.
  - `variant`: QUANTITY adds 1; SERIALIZED adds the line using the scanned IMEI.
  - `model`: a variant picker dialog (radio list), then adds and offers "Remember this barcode" for a GTIN or model number. A TAC is already model-level.
  - `none`: a dialog to choose the product (brand/model/variant radio list) and "Save mapping", then add.
- Serialized lines show "Add 2nd IMEI" (an input that commits on Enter).
- Each line has a unit cost input (saved on blur via `set_receipt_line`) and a remove button.
- "Confirm receipt" calls `commit_receipt` with a client-generated idempotency key, which is kept in state so retries reuse it.
- Success and error feedback is visual plus a short beep (Web Audio). The scan list stays reviewable.

- [ ] **Step 1: Failing e2e tests** (with IMEIs from `tests/support/imei.ts`):
  - **Scenario 1:** `clerk.barsha` starts a session, types a fresh S24 IMEI into "Scan or type a code" + Enter, sets cost 2400 and confirms. Stock for `SM-S921-8-256-GRY` at DXB-02 shows 1. In a new session, the same IMEI shows "Already in stock".
  - **Scenario 2:** scan an A16 IMEI (ambiguous TAC), pick `SM-A165-4-128-BLK`, then "Add 2nd IMEI" with a second IMEI, cost 520, confirm. Stock shows 1 (not 2).
  - **Scenario 3:** scan GTIN `6941812712345` three times, cost 230, confirm. The Redmi 4/128 stock at DXB-02 goes from 4 to 7.
  - **Unknown barcode:** scanning `9999999999994` opens "Choose product". The clerk picks Redmi 8/256 with "Save mapping"; the next scan of the same code adds directly.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** PASS, commit.

### Task 6: Stock adjustment screen

**Files:** `src/app/b/[branchCode]/inventory/adjust/page.tsx`, `src/domains/inventory/adjust-form.tsx`, `src/domains/inventory/actions.ts`, e2e in `tests/e2e/inventory.spec.ts`

**Behavior:**
- Lists the branch's QUANTITY variants as radios. Inputs: "Change" (signed integer) and "Reason" (required).
- Submits `adjust_stock` with a per-form idempotency key and shows the new count.
- Without `inventory.adjust`, the page returns 404.

- [ ] **Step 1: Failing e2e test.**
  - `clerk.barsha` adjusts Redmi 4/128 at DXB-02 by −1 with the reason "Damaged in store", and the stock page shows 3.
  - A reason shorter than 3 characters shows an error.
  - `sales.deira` opening `/b/DXB-01/inventory/adjust` sees the not-found page.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** PASS, commit.

### Task 7: Review and deploy to dev

- [ ] Run the full suite, then do a whole-branch review with a fresh reviewer and the TDD fix pass.
- [ ] Push to `dev`; the deploy workflow applies 0008–0009 to the dev project.
- [ ] Run the security advisor on dev.
- [ ] Production: not in scope (the owner asked to stay on dev).

## Out of scope for Phase 2

External product-data providers (§4/§17), printing internal labels, serialized adjustments (damage or write-off of a single device), suppliers as a table, stock counts (cycle counts).
