# Phase 5: Branch Transfers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (chosen). Checkbox steps.

**Goal:** Move stock between branches of a company with a controlled workflow:
1. Requested.
2. Approved (stock reserved at the source).
3. Dispatched (exact devices and quantities leave the source and are in transit).
4. Received in full, or partially then closed.

Transfers can be cancelled before dispatch. After dispatch, the source can close the undelivered remainder with a reason: boxes counted and phones scanned back at the source return to stock, and the rest is written off (TRANSFER_IN then ADJUSTMENT).

**Architecture:** Same RPC pattern as stock and sales: permission check, company and branch check, row locks, idempotent, with ledger and audit writes. `TRANSFER_OUT` and `TRANSFER_IN` movements keep every branch's balance in line with its ledger.

**Spec:** [PROJECT_BLUEPRINT.md](../../../PROJECT_BLUEPRINT.md) §9 and §16 scenario 7. Earlier phases' Global Constraints apply.

## Global Constraints

- **Stock rules**
  - In-transit stock is never sellable at either branch.
  - Dispatch removes stock from the source's `on_hand` (and from its reservation) and adds it to the source's `in_transit_out`.
  - Only stock that has been received and accepted becomes `on_hand` at the destination.
  - Transfers keep acquisition costs (device costs travel with the device) and are never sales.
- **Status flow**
  - `REQUESTED → APPROVED → DISPATCHED → (PARTIALLY_RECEIVED →)* RECEIVED`.
  - `REQUESTED | APPROVED → CANCELLED`.
  - `DISPATCHED | PARTIALLY_RECEIVED → CLOSED` (remainder returned to source or written off).
- **Permissions**
  - Request: `transfers.request` in the source or destination.
  - Approve and close: `transfers.approve` in the source.
  - Dispatch: `transfers.dispatch` in the source.
  - Receive: `transfers.receive` in the destination.
  - Cancel: whoever may request or approve it.
  - Visible to anyone with `inventory.view` in either branch.
- **Serialized lines** dispatch and receive specific devices:
  - A dispatched device must be `IN_STOCK` at the source; it becomes `IN_TRANSIT`.
  - On receipt it moves to the destination as `IN_STOCK`.
- Transfer numbers run per company (`org_sequences`).
- **New error codes:** `transfer_invalid_state`, `transfer_device_mismatch`.

## Review Focus

1. **Overselling during a transfer:** reserved and in-transit units can't be sold or adjusted away at the source, and in-transit units aren't sellable at the destination.
2. **Receiving more than was dispatched**, or the same device twice: rejected.
3. **Concurrent approve and sale of the last units:** one of them fails cleanly.
4. **Dispatching another branch's device, or a device not in stock:** rejected.
5. **Reconciliation:** each branch's ledger sum equals its `on_hand` after every step, including close with return or write-off.

## Tasks

### Task 1: Migration 0015 (tables + RPCs) with pgTAP `130_transfers.test.sql`

   - **Tables:**
     - `stock_transfers`;
     - `stock_transfer_items(quantity_requested, quantity_dispatched, quantity_received)`;
     - `stock_transfer_devices(received bool)`;
     - `transfer_receipts` (receive idempotency).
   - **RPCs:**
     - `request_transfer(p_from, p_to, p_items, p_note, p_key)`
     - `approve_transfer(p_id)`
     - `cancel_transfer(p_id, p_reason)`
     - `dispatch_transfer(p_id, p_devices uuid[], p_key)`
     - `receive_transfer(p_id, p_items, p_devices uuid[], p_key)`
     - `close_transfer(p_id, p_items [{item_id, quantity}], p_devices uuid[], p_reason)` (review fix: returns must be counted or scanned; unit cost is snapshotted at dispatch)
     - `company_branches()`: names of the company's branches, for choosing the other end of a transfer.
   - **What the tests cover:**
     - the full happy path, with balances checked at each step;
     - a partial receive, then close with return and with write-off;
     - cancelling releases the reservation;
     - every rejection rule;
     - permissions and company isolation;
     - reconciliation.
   - **Concurrency test:** approve and sell the last unit at the same moment.
### Task 2: Transfers screens

   - **List** (`/b/[code]/transfers`): incoming and outgoing, with status.
   - **New request** (`/transfers/new`): from/to branch radios and a quantity per product.
### Task 3: Transfer detail (`/transfers/[id]`), with actions by status and permission

   - Approve or Cancel.
   - Dispatch: scan the IMEIs of serialized lines.
   - Receive: a quantity per line, and scanned IMEIs.
   - Close the remainder: return to source or write off, with a reason.
   - **e2e scenario 7:**
     - Deira sends 3 Redmi 14C and 1 Galaxy A05 to Al Barsha.
     - After dispatch: Deira's on-hand drops, Al Barsha is unchanged, and the status is "In transit".
     - Al Barsha receives 2 Redmi plus the A05 (partial), then the last Redmi. Each step shows only the received stock as available.
### Task 4: Review, fix, deploy to dev

## Out of scope

Partial dispatch (dispatch sends the full approved quantity), transfer cost reporting, and auto-replenishment suggestions.
