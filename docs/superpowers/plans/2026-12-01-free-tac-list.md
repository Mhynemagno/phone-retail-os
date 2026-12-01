# Free phone-model list (TAC list) as the first IMEI lookup

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (chosen). Checkbox steps.

**Goal:** identify unknown phones while receiving using a free, stored copy of a public TAC list, so no outside call,
cost, cap or trial is needed for most models. The paid provider from [2026-12-01-imei-lookup.md](2026-12-01-imei-lookup.md)
stays as an optional fallback.

**Source:** [MoazEb/tac-database](https://github.com/MoazEb/tac-database), MIT licence, 275,864 TACs, updated Oct 2026
(built from the Osmocom TAC list and Optus' public V36 TAC list). Pinned to a commit; refreshed by re-running a workflow.
Osmocom's own site is unusable (TLS certificate for another host; code last updated 2019).

## Global Constraints

- Lookup order while receiving: the shop's remembered mapping (existing) → **the stored list** → paid provider (only if
  configured, 50/day cap) → the normal "pick the product" dialog.
- The stored list is global reference data, not company data: readable only through `lookup_tac_model(tac)`, which needs
  `inventory.receive`. The table itself is not readable from the app.
- Loading replaces the whole table in one transaction and refuses a file with fewer than 100,000 usable rows (a truncated
  download must never wipe the list).
- Names are cleaned for display and catalog pre-fill: brand prefix removed, `INFINIX, INFINIX HOT 40` rows handled,
  words title-cased except ones with digits (`A16`, `5G`), `IPHONE` → `iPhone`. TACs shorter than 8 digits are
  zero-padded; anything else invalid is skipped.
- Attribution: suggestions say "(from the open phone list)".

## Tasks

1. **Migration 0023 + pgTAP `220_tac_models`:** `public.tac_models(tac, brand, model)` with checks, RLS on and no
   policies; `lookup_tac_model(p_tac text) returns table(brand text, model text)`; hardening allowlist.
2. **`src/domains/lookup/tac-list.ts` `parseTacList(csv)`** with unit tests (quoted commas, `""` escapes, padding,
   brand-prefix and brand-repeated rows, casing, duplicates keep the first).
3. **`scripts/load-tac-list.mjs <csv>`** (env `DATABASE_URL`) and workflow `tac-list.yml` (manual, `dev` → dev project,
   `main` → production with approval) that downloads the pinned commit's CSV and loads it.
4. **`suggestModelAction`** asks the stored list first. e2e: a seeded TAC is suggested and pre-selected without any
   call to the provider.
5. **RUNBOOK:** how to load and refresh the list; licence note.

## Review Focus

1. A broken or tiny CSV cannot empty the table.
2. No company can read or change the list except through the lookup function.
3. The provider is never called for a TAC the list knows.
