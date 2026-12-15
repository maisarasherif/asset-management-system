# Choose how publication closes an inspection cycle

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: [Protect published renewals from overlapping certificate edits](./03-certificate-write.md), [Preserve inspection and issuance history when equipment changes](./04-inspection-history.md), [Set the business date and month-end rules across products](./15-calendar.md)

## Question

Which inspection belongs to a publication if the scanner creates work after publication starts but before the certificate update?

Define ordering across the scanner, certificate lock, completion trigger and next-cycle creation. Include a short-lived renewal already inside the next due window, a retry, and a successful maintenance scan that starts before midnight and ends after it. When must a catch-up pass run?

**Proposed phase 2 regression check**

Force both lock orderings using two database connections. Expect one completed prior cycle and only legitimately due new work. Cross Dubai midnight with the last asset locked and assert newly due plans and inspections appear.

**Planning references**

- [An inspection opened during publication can survive the renewal](../../../docs/audits/bug-audit.md#L633) · High (W3)
- [A successful scan spanning midnight can skip an entire day](../../../docs/audits/bug-audit.md#L668) · Medium (W5)

## Comments

### 14 December 2026 · Archive decision

The owner confirmed that archive cancels any open or in-progress inspection for the affected certificate and records the archive reason, actor and time. Keep the inspection in history as Cancelled. Resolve unfinished approvals and required file cleanup before archive, as agreed in the earlier history decision. Perform cancellation and archive together. A completed inspection retains its issuance link and history. [Inspection history decision](./04-inspection-history.md)

### 14 December 2026 · Resolution

Successful publication closes the inspection for the old certificate period. The owner confirmed that if the replacement is already within the inspection window, AMS opens a separate inspection immediately with its own work order number.

#### Publication and scan behavior

- Serialize inspection creation, publication and archival on the certificate and recheck the current state after taking the lock. During publication, identify the existing open work order by ID before updating the certificate. Close that order and link it to the completed issuance in the same transaction as the document and date changes. Work order identity determines which cycle closes. Preserve the sequence of recorded timestamps independently. If there is no open order to close, publish without inventing a completed inspection. [Current publication sequence](../../../ams-server/certificateissuance/issuance.go#L318), [current inspection triggers](../../../ams-server/db/migrations/000060_shared_work_orders.up.sql#L41)
- Evaluate the newly published certificate after closing the prior order. Open at most one successor immediately when it is due under the existing 30-day rule. A failed publication leaves current work intact, and a replay of a completed issuance leaves the successor untouched. A scanner that waited for publication or archive must recheck the current certificate before creating work. The unique constraint on active inspections remains the last line of protection against duplicate work. [Inspection creation](../../../ams-server/db/migrations/000060_shared_work_orders.up.sql#L19), [certificate revision decision](./03-certificate-write.md)
- Record archive cancellation for each affected open or in-progress inspection, including inspections under archived parent equipment. Retain the original equipment and due date, cancellation reason, actor and timestamp. Exclude archived certificates and equipment from new scans and work actions. Keep this cancellation in the archive operation. Completing an inspection still requires successful issuance. [Archive decision](./04-inspection-history.md), [current inspection actions](../../../ams-server/controllers/maintenanceController.go#L213)
- Use one Dubai date throughout a maintenance and inspection scan. If a successful background pass finishes on a later Dubai date, run a full catch-up pass with the new date before sleeping. Keep passes sequential and retain the existing error backoff. The manual endpoint reports its single pass for the date it captured. [Current scan loop](../../../ams-server/maintenance/plans.go#L154), [calendar decision](./15-calendar.md)

#### Rollout and regression evidence

1. Use one protected publication path for all serving instances. Deploy the updated scanner and archive-aware protections before relying on cancellation or the catch-up pass. A fallback must retain work order identity and archive guards or pause the affected operations.
2. In Go and PostgreSQL, force both lock orderings between publication and scanning. Check that the correct prior job closes even when transaction timestamps suggest a different order. Test a replacement outside the window and one expiring within seven days, publication failure and retry, replay and archive racing a scan. Verify at most one active inspection and stable historical IDs and issuance links. [Shared work-order tests](../../../ams-server/shared_work_orders_integration_test.go)
3. Cross Dubai midnight while the last pre-midnight asset is blocked. Verify the background catch-up finds a newly due plan and inspection on untouched equipment and that repeated passes create no duplicate work. In Newman and Playwright, verify the new work order number after a short renewal and cancellation history after archive. Extend the [maintenance integration tests](../../../ams-server/maintenance_integration_test.go), [shared work-order API suite](../../../tests/regression/api/shared-work-orders.postman_collection.json) and [browser suite](../../../tests/regression/e2e/shared-work-orders.spec.ts).

#### Effect on other decisions

This settles the archive cancellation left open by the [inspection history decision](./04-inspection-history.md). The [in-use type transition decision](./17-type-transitions.md) can address obligations that change without a renewal or archive. Keep the same Dubai day boundary in [scan outcomes](./21-scan-results.md).
