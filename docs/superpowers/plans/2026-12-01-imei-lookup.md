# IMEI model lookup through an outside provider

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (chosen). Checkbox steps.

**Goal:** when staff receive a phone whose IMEI the shop has never seen, the app asks an outside IMEI database what model it is ("Looks like Samsung Galaxy A16 5G") and highlights the matching product, so staff confirm it with one tap instead of searching. Local-first stays (blueprint §4): known codes never leave the app.

**Spec:** [PROJECT_BLUEPRINT.md](../../../PROJECT_BLUEPRINT.md) §4 (local-first lookup, external providers, caching rights), §12 (restrict IMEI access), §17 (evaluate coverage and cost before choosing).

## Global Constraints

- **Only the TAC is sent.** The TAC is the first 8 digits of the IMEI and identifies the model, not the phone. The full IMEI never leaves the app.
- **Nothing from the provider is stored.** Their terms forbid it: HiCellTek API terms §3/§5, imeicheck.com clause 5. A lookup only produces an on-screen suggestion.
  - What persists is the shop's own confirmed choice, through the existing "Remember" mapping (`map_identifier`, TAC → model).
  - Once remembered, that model is recognised locally and never looked up again.
- **Providers are swappable**, set by server-only environment variables:

  | Variable | Values |
  |---|---|
  | `IMEI_LOOKUP_PROVIDER` | `hicelltek` or `imeicheckpro`; unset means the feature is off |
  | `IMEI_LOOKUP_API_KEY` | the provider's key |
  | `IMEI_LOOKUP_BASE_URL` | optional override |

- **Providers:**
  - **HiCellTek:** `POST {base}/api/v1/tac/lookup`, header `X-Api-Key`, body `{"query": tac}`. A 200 returns `brand.name`, `model` and `marketing_name`; a 404 means unknown.
  - **imeicheckpro:** `GET {base}/api/tac/{tac}`, header `X-API-Key`. A 200 returns `object.brand` and `object.model` (the marketing name); a 404 means unknown.
  - **imeicheck.com is excluded:** it only accepts full IMEIs.
- **Cost guard:** at most **50 outside lookups per company per day**, counted in the database (`take_external_lookup()`, which needs `inventory.receive`). Only counts are stored, never results.
- **Fail soft:**
  - A 4-second timeout.
  - Any provider error, a missing key or an exhausted cap gives no suggestion, and the existing "pick the product" dialog works as before.
  - Errors are logged with the TAC only.
- **Attribution:** the suggestion shows its source ("from HiCellTek").
- **Matching to the catalog** is a pure function:
  - brand equal, ignoring case;
  - model names compared after lower-casing and dropping spaces, punctuation and a trailing "5G".
  - Matching SKUs are listed first; a single match is pre-selected.
  - With no match, the dialog links to "Add it to the catalog", which pre-fills brand and model.

## Review Focus

1. No full IMEI in any outbound request or log line.
2. A provider outage, a 429 response or a slow reply never blocks receiving.
3. Neither the cap nor the API key can be reached from the browser. The key stays server-side, and the cap is enforced in the database.
4. Another company's catalog is never suggested.

## Tasks

1. **Migration 0022 and pgTAP `210_external_lookup.test.sql`:** the cap, permissions and the 50/day limit.
2. **Provider adapters and catalog matching:** `src/domains/lookup/external/*`, with unit tests using a mocked `fetch`. The tests check that only 8 digits are sent and cover found, not found, 429 and timeout.
3. **`suggestModelAction`, the receiving dialog suggestion, and catalog pre-fill.**
4. **e2e `imei-lookup.spec.ts`** against a local mock provider started in Playwright's global setup:
   - a Galaxy A16 is suggested and pre-selected;
   - an unknown model links to the catalog pre-filled;
   - the mock only ever received 8-digit TACs.
5. **RUNBOOK:** how to turn it on (sign up, add the key in Vercel), the provider evaluation checklist, and the storage terms.

## Out of scope

- Barcode (GTIN) lookup, which comes next and uses the same shape.
- Showing provider specs.
- Lookups at the POS: an unknown IMEI there means the phone isn't in stock.
