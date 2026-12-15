# Choose the authoritative order for stock history

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: [Keep a stock adjustment bound to its store and part](./05-stock-target.md)

## Question

What should determine the order of stock changes when a usage transaction starts first and acquires the stock lock last?

A count moves a balance from 10 to 12 while a usage waits on an order. The usage then leaves 11. Which sequence and time fields should appear, how do corrections participate and how should mixed old and new entries paginate?

**Proposed phase 2 regression check**

Force a blocked usage, intervening count and correction. Compare the latest displayed balance with the locked stock row, including equal timestamps and a history page boundary.

**Planning references**

- [Stock history can show the wrong final change](../../../docs/audits/bug-audit.md#L721) · Medium (I2)

## Comments

### 14 December 2026 · Stock on work order cancellation

The owner confirmed that recording a part on a work order should debit stock immediately and requested that cancellation return it to stock. Saving usage already debits the selected store and records the stock change in one transaction. The maintenance cancellation path currently closes an eligible work order without returning parts. [Record usage](../../../ams-server/maintenance/inventory.go#L81), [cancel work order](../../../ams-server/maintenance/work_orders.go#L122)

The owner clarified that staff confirm the work order only once all work is done. Use the existing **Complete work order** action for that confirmation once the job is finished and parts usage has been recorded. Each usage entry affects stock when saved. [Work order actions](../../../ams-frontend-cloudscape/src/features/maintenance/WorkOrderDetailPage.tsx#L42)

The owner confirmed that completed work orders are read-only, including their recorded parts usage. Verify that a delayed edit, usage entry, usage correction or cancellation after completion leaves the work order and stock unchanged. The existing work order and inventory services already guard closed orders. [Work order guard](../../../ams-server/maintenance/work_orders.go#L100), [usage guard](../../../ams-server/maintenance/inventory.go#L69), [correction guard](../../../ams-server/maintenance/inventory.go#L122)

For any return, credit the original store and part for the amount still recorded after any corrections. Save the cancellation and its stock return together, credit each eligible quantity once, and preserve the original debit and return as separate history entries. Confirm how to handle parts that were installed, damaged or otherwise unavailable to return before finalizing the cancellation rule.

### 14 December 2026 · Resolution

- Deduct parts when usage is saved. Mark the order complete only after the job is finished and parts usage is recorded. Completed orders and their usage entries are read-only.
- For an eligible cancellation, credit only the quantity the operator confirms was physically returned, up to the quantity still recorded after corrections. Credit the original store and part. A cancelled job with two parts issued and one returned credits one part. Record that credit once, with the cancellation and its history entry in the same transaction. Reuse the existing stock and correction logic. An older caller that omits return quantities retains the existing cancellation behavior. [Stock writes](../../../ams-server/maintenance/inventory.go#L37), [work order actions](../../../ams-server/maintenance/work_orders.go#L122)
- Put the most recently applied change first for each store and part, including counts, usage, corrections and returns. Store the existing stock version from each successful change on its history entry as part of the same write. Display the change time separately. Keep old rows in their recorded order with a stable tie-breaker where no version is available. [Stock version and history](../../../ams-server/db/queries/spare_parts.sql#L28)

Verify a count and usage that start and finish in different orders, equal timestamps, and paging across old and new history. Confirm that the newest new entry agrees with the live balance. Test a partial return, a duplicate cancellation request and an attempted usage change after completion. Verify that mixed-version readers accept the added history field, and enable version-based ordering once every stock write path records it.
