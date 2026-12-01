# Phase 3: Smart Sales Assistant Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (chosen). Steps use checkbox (`- [ ]`) syntax.

**Goal:** A salesperson enters a customer's budget (AED), intended usage and optional preferences. They get a ranked list of phones that are **actually available in their branch** at the right price, with plain-language reasons and trade-offs grounded in verified specs. They can then compare 2–3 phones side by side.

**Architecture:**
- **Hard filters in PostgreSQL** (`assistant_candidates` RPC): branch availability, price after branch override, budget, brand, minimum storage/RAM, 5G and NFC.
- **Ranking, reasons and comparison** are deterministic, pure TypeScript (`src/domains/assistant/*`), fully unit-tested. No AI dependency (blueprint §6).

**Spec:** [PROJECT_BLUEPRINT.md](../../../PROJECT_BLUEPRINT.md) §6, §7 and §16 scenarios 4–5. Phase 1 and 2 Global Constraints still apply.

## Global Constraints

- **Grounded only:** recommendations never invent prices, specs or stock.
  - Prices come from `branch_prices` (if set) or `product_variants.default_price`.
  - Stock is `on_hand - reserved > 0` in the selected branch.
  - Specs come only from `product_models.specs` merged with `product_variants.spec_overrides`.
- **Missing specs:**
  - A missing spec is shown as "Not verified".
  - Its criterion is dropped from that phone's score: the remaining weights are re-normalized, so a missing spec is never treated as a weakness.
  - A phone with less than half of the usage's weight known is flagged "Limited spec data".
- **No naive camera or battery claims:** megapixels never count as camera quality, and battery mAh alone is never presented as "longer battery life". Camera scoring uses OIS and max video only, and the explanation text says camera quality isn't independently verified.
- **Configurable weights:** usage profiles and weights live in one validated config (`src/domains/assistant/profiles.ts`, Zod-checked by a unit test: non-negative, each profile sums > 0).
- **Other branches:** not shown in this phase. Spec §6 makes it optional; if added later it must be labelled "Other branch".
- **Permissions:** needs `assistant.use` in the branch. Prices are visible to anyone with access; costs are never selected.

## Spec schema (`src/domains/assistant/specs.ts`, Zod)

All keys are optional:

| Key | Type |
|---|---|
| `chipset` | string |
| `performance_tier` | `"entry" \| "mid" \| "upper_mid" \| "flagship"` |
| `display_inches` | number |
| `refresh_hz` | number |
| `panel` | `"LCD" \| "OLED"` |
| `battery_mah` | number |
| `charging_w` | number |
| `has_ois` | boolean |
| `video_max` | `"1080p" \| "4K"` |
| `network_5g` | boolean |
| `nfc` | boolean |
| `update_years` | number |
| `os` | string |
| `weight_g` | number |
| `ip_rating` | string |

`parseSpecs(json)` drops unknown or invalid keys and returns typed specs.

## Review Focus

1. **A phone in budget but out of stock** (or only in another branch) never appears. Tested in Task 2.
2. **A branch price override** changes eligibility and the price shown (default AED 349 with a branch price of 299 is eligible at 300). Tested in Tasks 2 and 4.
3. **Missing specs** never lower a score or produce a "weakness". Tested in Task 3.
4. **Budget input edge cases:** empty, 0, negative, non-numeric, or a huge number. The form errors cleanly and nothing throws. Tested in Task 4.
5. **Comparing a phone from another company or branch** via a crafted URL shows only accessible phones. Tested in Task 5.

---

### Task 1: Spec schema, demo specs and budget stock

**Files:** `src/domains/assistant/specs.ts` (+ test), `supabase/seeds/10_demo.sql`

Seed changes (fictional demo specs, `spec_source = 'Demo data (fictional)'`, `spec_verified_at = now()`):
- Specs for all demo models.
- New budget models:
  - Redmi A3, 3/64, QUANTITY, AED 299: 6 in stock at DXB-01.
  - Galaxy A05, 4/64, SERIALIZED, AED 289: 2 devices at DXB-01, with IMEIs, costs and OPENING movements.
  - Nokia C32, 4/64, QUANTITY, AED 279: no stock anywhere.
- Branch price: Redmi 14C 4/128 at DXB-01 = AED 299 (default 349).

- [ ] **Failing test:** `parseSpecs` keeps valid keys, drops unknown keys and wrong types, and accepts an empty object.
- [ ] Implement, reset the DB, commit.

### Task 2: Migration 0011: `assistant_candidates`

`public.assistant_candidates(p_branch_id uuid, p_max_price numeric, p_brand_ids uuid[], p_min_storage_gb int, p_min_ram_gb int, p_require_5g boolean, p_require_nfc boolean)` returns rows of:
- `variant_id, sku, brand, model, ram_gb, storage_gb, color, price, available, specs jsonb, spec_source, spec_verified_at`

Rules:
- Requires `app.has_permission(p_branch_id, 'assistant.use')`, otherwise `forbidden`.
- `p_max_price` must be > 0 and ≤ 1,000,000, otherwise `invalid_input`.
- Only active variants of the caller's company with `available > 0` in that branch and `price <= p_max_price`.
- Null filters are ignored. 5G and NFC are read from the merged specs and must be `true` when required.
- Ordered by price.
- Plus `assistant_alternatives(...)`: the same filters with the budget raised by 20%, returning rows priced above the budget, labelled by the UI as "Slightly over budget".

- [ ] **Failing pgTAP test `090_assistant.test.sql`:**
  - A budget of 300 at A1 includes the in-stock ≤300 variants.
  - It excludes an out-of-stock variant, a variant stocked only in A2, and a >300 variant.
  - The branch price override makes a 349 variant eligible at 299, and the row shows 299.
  - The brand filter works, and min storage works.
  - `require_5g` excludes phones whose spec is missing or false.
  - A stock clerk (no `assistant.use`) gets `forbidden`.
  - Company B sees nothing of A.
  - A budget of 0 raises `invalid_input`.
  - Alternatives return only rows priced between 300 and 360.
- [ ] Implement, `test:db`, `db:types`, update the 050 allowlist, commit.

### Task 3: Scoring, reasons, comparison (pure TS)

**Files:** `src/domains/assistant/profiles.ts`, `scoring.ts`, `compare.ts` (+ tests)

- **Usages:** browsing, gaming, photography, business, everyday, video, accessibility (spec §6 table).
- **Criteria** (each normalized 0..1):
  - `performance`: tier entry .25, mid .5, upper_mid .75, flagship 1
  - `ram`: GB / 12
  - `battery`: (mAh − 3000) / 3000
  - `refresh`: (Hz − 60) / 60
  - `display_size`: (in − 6.0) / 0.9
  - `display_quality`: OLED 1, LCD .5
  - `camera`: OIS .5 + 4K video .5
  - `storage`: GB / 256
  - `connectivity`: 5G .6 + NFC .4
  - `software`: years / 7
  - `value`: 1 − price / budget

  All values are clamped to 0..1, and a criterion is undefined if its inputs are missing.
- `rankCandidates(candidates, usage, budget)` returns, sorted by score then price:
  - `score` (0–100)
  - `reasons`: top contributing criteria as sentences built from actual values (e.g. "5,000 mAh battery")
  - `tradeOffs`: the weakest known criteria in this usage, worded as trade-offs
  - `unknown`: criteria not verified
  - `limitedData` flag
- `compareVariants(items, usage)` returns:
  - comparison rows (label, value per phone, best index or null when tied or unknown)
  - per-phone `strengths` and `weaknesses` (only from known values)
  - a `verdict` for the usage naming the higher-scoring phone and why, or "Too close to call" within 5 points.

  Megapixels are never compared.

- [ ] **Failing tests:**
  - A gaming ranking prefers a 120 Hz, upper-mid phone over a 60 Hz entry phone.
  - A phone missing `refresh_hz` isn't scored below an identical phone that has it (when the other criteria are equal, it is equal or close).
  - Reasons cite real values.
  - An all-unknown phone gets `limitedData` and no weaknesses.
  - The profiles validate (Zod).
  - Compare marks "best" per row, never marks unknowns, and gives a too-close verdict for near-equal phones.
- [ ] Implement, commit.

### Task 4: Assistant screen

**Files:**
- `src/app/b/[branchCode]/assistant/page.tsx` (a GET form whose search params drive server-rendered results)
- `src/domains/assistant/queries.ts`
- `src/domains/assistant/form.ts` (Zod parsing of search params)
- `tests/e2e/assistant.spec.ts`

**Behavior:**
- Form fields:
  - **Budget (AED):** required, > 0.
  - **Usage:** radio buttons, default "everyday".
  - **Brand:** checkboxes from the company's brands.
  - **Minimum storage:** select: any, 64, 128, 256.
  - **Needs:** 5G and NFC checkboxes.
- Results appear as ranked cards. Each card shows the name, SKU, price, "N in stock", the score, reasons, trade-offs, "Not verified: …" and the spec source and date. Each card has a "Compare" checkbox; selected phones go to `/compare?ids=`.
- The "Slightly over budget" section appears when fewer than 3 matches are found.
- An empty result explains which filters excluded phones (no stock in budget, versus filters too strict).

- [ ] **Failing e2e test:**
  - `sales.deira` with budget 300 and browsing sees Galaxy A05 (AED 289), Redmi A3 (AED 299) and Redmi 14C 4/128 (AED 299, the branch price).
  - It doesn't see Nokia C32 (out of stock) or anything over 300 in the main list.
  - Each card shows "in stock".
  - A budget of `-5` shows an error message.
  - `clerk.barsha` opening the assistant gets the not-found page.
- [ ] Implement, commit.

### Task 5: Comparison screen

**Files:** `src/app/b/[branchCode]/compare/page.tsx`, `src/domains/assistant/compare-view.tsx`

**Behavior:**
- `?ids=` holds 2–3 variant ids, plus optional `usage` and `budget`.
- Rows are loaded through `assistant_candidates` with a high budget, so only phones accessible in this branch and in stock appear.
- The page shows a side-by-side table with "best" markers, strengths and weaknesses per phone, and a verdict for the usage. Unknown values read "Not verified".
- Fewer than 2 valid phones shows "Choose 2 or 3 phones to compare".

- [ ] **Failing e2e test:**
  - From the assistant results, select Galaxy A05 and Redmi A3, then Compare. The table shows both prices and a battery row, and the verdict mentions browsing.
  - A crafted URL containing a company 2 variant id shows only the accessible phone, with the "Choose 2 or 3" message.
- [ ] Implement, commit.

### Task 6: Review and deploy to dev

- [ ] Run the full suite, then a fresh-reviewer whole-branch review and the TDD fix pass.
- [ ] Push to `dev`; migrations go through the gated deploy.
- [ ] Run the security advisor.
- [ ] No production promotion.

## Out of scope

- Natural-language input / AI explanations (optional later, §6).
- Other-branch availability.
- External spec providers.
- Editing specs in the UI (the catalog admin screen comes later).
