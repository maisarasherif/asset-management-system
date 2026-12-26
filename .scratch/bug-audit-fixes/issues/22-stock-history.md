# Handle parts returned on work order cancellation

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: [Keep a stock adjustment bound to its store and part](./05-stock-target.md)

### 14 December 2026 · Resolution

- Deduct parts when usage is saved. Mark the order complete only after the job is finished and parts usage is recorded. Completed orders and their usage entries are read-only.
- For an eligible cancellation, credit only the quantity the operator confirms was physically returned, up to the quantity still recorded after corrections. Credit the original store and part. A cancelled job with two parts issued and one returned credits one part. Record that credit once, with the cancellation and its history entry in the same transaction. Reuse the existing stock and correction logic. An older caller that omits return quantities retains the existing cancellation behavior. [Stock writes](../../../ams-server/maintenance/inventory.go#L37), [work order actions](../../../ams-server/maintenance/work_orders.go#L122)

Check partial and duplicate returns, the original store balance and rejection of usage changes after completion.
