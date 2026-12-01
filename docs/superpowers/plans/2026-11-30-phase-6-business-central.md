# Phase 6: Business Central (management reporting) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (chosen). Checkbox steps.

**Goal:** Owners and managers get one reporting screen (`/central`) across the branches they may see. It covers:
- sales, VAT, profit and margin;
- payment methods and daily cash;
- best sellers and staff sales;
- stock value, low stock, slow movers and stock aging;
- pending transfers;
- a stock-integrity check.

Every table can be exported to CSV. The branch home page shows today's figures for that branch.

**Architecture:**
- **SQL:** read-only `security definer` report RPCs. Each one checks `reports.view` per branch and returns only the cost and profit columns the caller may see (null otherwise).
- **TypeScript:** totals and classifications are pure TS in `src/domains/reporting/`, unit-tested. No new tables.

**Spec:** [PROJECT_BLUEPRINT.md](../../../PROJECT_BLUEPRINT.md) §8 (VAT and profitability), §10, §12, §13 (CSV export) and §16 scenario 8. Earlier phases' Global Constraints apply.

**Split:** the roadmap's Phase 6 also lists company sign-up, Excel import, load testing and the outage procedure. They become **Phase 6b**, with their own plan. This plan is reporting only.

## Global Constraints (report definitions)

- **Business dates:**
  - A record's business date is `(created_at at time zone 'Asia/Dubai')::date`.
  - The filters `p_from`/`p_to` are inclusive business dates, and a range covers at most 366 days.
- **Revenue:**
  - Sales count by **selling branch**, on the sale's business date. Only `COMPLETED` sales count; voided sales are left out entirely (voids are same-day).
  - **Returns** are booked on the return's business date at the selling branch.
  - Return amounts are the split `process_return` stores on each return line (since 0014). A line returned over several visits therefore nets to exactly zero.
  - Sales (incl. VAT) = Σ `gross_amount`. Net sales = Σ `net_amount` − returns net. VAT collected = Σ `vat_amount` − returns VAT.
  - Discounts = Σ `discount_amount`. Units = Σ `quantity` − returned units.
- **Profit:**
  - COGS = Σ `sale_item_costs.unit_cost × quantity` − returned units × `unit_cost`.
  - Gross profit = net sales − COGS. Margin = gross profit / net sales (null when net sales is 0).
  - Lines with no cost snapshot are counted in `lines_without_cost`, so a profit that leaves them out is visibly flagged.
- **Payment fees:** Σ `fee_amount` of `SALE` payments on completed sales. Contribution = gross profit − fees.
- **Payments report** (needs `reports.financial`, matching the permission's description "daily cash"): every recorded payment on its business date, grouped by branch and method. It shows received (`SALE`) and refunded (`REFUND`, including void refunds). Cash due in the drawer = cash received − cash refunded.
- **Permissions, per branch:**
  - `reports.view` for any report.
  - `reports.financial` for fees.
  - `reports.financial` **and** `costs.view` for COGS, profit, margin and stock value.
  - Columns the caller may not see come back `null`, never `0`.
  - If an explicitly requested branch lacks `reports.view`, the call raises `forbidden`. A null or empty branch list means every branch where the caller has `reports.view` (none → `forbidden`).
- **Stock:**
  - Value at cost = quantity `on_hand × avg_unit_cost` plus, for serialized items, Σ `device_unit_costs.acquisition_cost` of devices at the branch in `IN_STOCK`, `QUARANTINE` or `RESERVED`.
  - Low stock = available ≤ 2 (a fixed threshold until reorder levels exist).
  - Slow mover = on hand > 0 and neither a sale nor an arrival in the last 60 days (stock that just arrived isn't slow yet).
  - Aging uses the days since the oldest in-stock device arrived (serialized), or since the last `RECEIPT`/`OPENING`/`TRANSFER_IN` (quantity). Buckets: 0–30, 31–60, 61–90, 90+.
- **CSV export:**
  - RFC 4180 quoting.
  - Cells starting with `= + - @` (tab or CR) get a `'` prefix to block spreadsheet formula injection.
  - The export contains only what is on screen, so it never adds columns the caller can't see.

## Review Focus

1. **Cost leakage:** a role with `reports.view` but not `costs.view` must never receive COGS, profit or stock value from the RPCs, whether through the UI, a direct RPC call or the CSV.
2. **Cross-branch and cross-company:** a branch manager who asks for another branch, or for another company's branch id, gets `forbidden`. An area manager sees exactly their branches.
3. **Dubai date boundary:** a sale at 21:30 UTC belongs to the next Dubai business day.
4. **Returns and voids:** a return in a later period reduces that period, not the sale's period. A voided sale contributes nothing to sales or COGS. Totals equal the sum of the sale lines (no double counting from joins with payments).
5. **Bad filters:** from > to, a range over 366 days, malformed dates or branch ids in the URL. The page shows a clear message; nothing throws.

## Tasks

### Task 1: Migration 0016 reporting RPCs, with pgTAP `150_reporting.test.sql`

**Helper:** `app.report_branches(p_branch_ids uuid[]) → uuid[]`. It applies the permission rules above, checks the date range, and raises `forbidden` or `invalid_input`.

**RPCs** (all `stable security definer`, `set search_path=''`, executable by `authenticated`):
- `report_sales_daily(p_branch_ids uuid[], p_from date, p_to date)` returns `business_date, branch_id, sales_count, units, sales_gross, discounts, net_sales, vat, returns_count, returned_units, returns_gross, returns_net, returns_vat, cogs, returns_cogs, payment_fees, lines_without_cost`.
- `report_payments(p_branch_ids, p_from, p_to)` returns `business_date, branch_id, method_code, method_name, received, refunded, fees`.
- `report_products(p_branch_ids, p_from, p_to)` returns `variant_id, sku, brand, model, units, net_sales`, net of returns.
- `report_staff(p_branch_ids, p_from, p_to)` returns `branch_id, cashier_id, full_name, sales_count, units, net_sales, discounts`.
- `report_stock(p_branch_ids)` returns `branch_id, variant_id, sku, brand, model, tracking_method, on_hand, reserved, quarantined, in_transit_out, available, stock_value, last_sold_at, aging_since`.
- `report_stock_integrity(p_branch_ids)` returns `branch_id, variant_id, on_hand, ledger_sum` from `app.inventory_reconciliation_issues()`, limited to the permitted branches.

**Tests:**
- Fixture: sales at A1 (one with a discount, one at 21:30 UTC, one voided, one with a later return) and a sale at A2, with payments.
- The owner's daily totals match hand-computed values, and the boundary sale lands on the next date.
- A return dated the next day reduces the next day.
- The voided sale is absent.
- The payment report balances.
- Permissions:
  - The branch manager gets only A1.
  - A request for A2 is `forbidden`.
  - A custom role with `reports.view` only gets null cogs, stock_value and fees.
  - The salesperson is `forbidden`.
  - Company B gets `forbidden` for A's branch ids.
- Bad range → `invalid_input`.
- The `050` allowlist is updated.

### Task 2: Reporting domain (pure TS) and CSV

`src/domains/reporting/{filters.ts, summary.ts, csv.ts}` with tests:
- `parseFilters(searchParams, today)` returns `{from, to, branchIds}` or an error message. The default is the first of the month to today (Dubai).
- `dubaiToday(now)`.
- `summarize(dailyRows)` returns KPIs: net sales, sales incl. VAT, VAT, units, sales count, discounts, returns, COGS, gross profit, margin, fees and contribution. Financial KPIs are null if any contributing row is null.
- `classifyStock(rows, today)` returns low stock, slow movers and aging buckets.
- `toCsv(headers, rows)`, with escaping and formula guarding.

### Task 3: `/central` screen, nav, and branch home "today"

- `src/app/central/{layout,page}.tsx`. A GET filter form (from, to, branch checkboxes) drives server-rendered sections:
  - KPI tiles; by branch; by day; payments and daily cash; top products and brands; staff; stock (value, low stock, slow movers, aging); pending transfers; stock integrity.
  - Each table has a "Download CSV" button (client, from the rendered rows).
- The nav item "Reports" becomes "Business Central" → `/central`.
- The branch home shows today's net sales, sales count, low-stock count and pending transfers when the user has `reports.view` there.
- **e2e `central.spec.ts`:**
  - `sales.deira` makes a POS sale, then the owner sees it in Business Central's net sales for Deira and in today's figures on Deira's home page.
  - `manager.barsha` sees only Al Barsha.
  - `sales.deira` opening `/central` gets the not-found page.
  - A bad date range shows a message.
  - The CSV download works.

### Task 4: Review, fix, deploy to dev

## Out of scope

- Charts.
- Reorder levels.
- Scheduled or emailed reports.
- Materialized summaries (live queries are fine at pilot volume).
- Sign-up, import, load test and outage procedure (Phase 6b).
