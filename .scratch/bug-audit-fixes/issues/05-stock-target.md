# Keep a stock adjustment bound to its store and part

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: none

## Question

What identifies a count or history dialog from opening through submission, and what should happen when navigation changes that identity?

Consider two stores with equal stock versions, browser Back, a stale store link, a warehouse default and a valid but unknown UUID. Which checks belong on the server, and what feedback should an operator receive when a count cannot be saved?

**Proposed phase 1 regression check**

Open B from A and navigate back with a count pending. Verify both balances, change logs and displayed store. Contrast a missing store with a real store holding zero units.

**Planning references**

- [Browser Back can submit a count to the previous store](../../../docs/audits/bug-audit.md#L704) · High (I1)
- [An unknown store looks like a valid store with zero stock](../../../docs/audits/bug-audit.md#L737) · Low (I3)

## Comments

### 13 December 2026 · Resolution, revised 14 December 2026

The owner chose to close the count form and discard unsaved input when the selected store changes, including through browser Back or Forward. If the operator returns and opens a new count, the form shows the current balance. The unsaved count from the previous store is never submitted.

#### Count and history behavior

- Capture the store ID, part ID and balance revision together when opening the form. Show the named store and part in the dialog. Use the captured identity to render the dialog and build the save request. A store change closes the dialog and prevents submission from the old render. Apply the same close-on-switch rule to read-only count history. Searching or paging within the same store does not change the target. [Current inventory page](../../../ams-frontend-cloudscape/src/features/maintenance/SparePartsPage.tsx#L35), [count and history dialogs](../../../ams-frontend-cloudscape/src/features/maintenance/SparePartsPage.tsx#L86)
- If Save already started before navigation, it remains a request for the original store and part. Report its result against that target. If the balance changed while the form stayed open on the same store, cancel the save and tell the operator to reopen the count and try again.
- Treat an omitted store selection as the Warehouse default. For an explicit store ID that no longer exists, show that the store is unavailable and let the operator choose a valid one. Hide the stock table and count actions for the missing store. A valid store with no balance row for a valid part still shows zero stock and can receive its first count. [Store ordering](../../../ams-server/db/queries/spare_parts.sql#L5), [warehouse and stock keys](../../../ams-server/db/migrations/000058_spare_parts_inventory.up.sql#L2)

#### API and rollout

1. Return a distinct not-found response for an unknown store on stock reads, history and writes. Apply the same distinction to an unknown part on part-specific operations. Keep existing malformed-ID validation and the valid zero-stock behavior.
2. Add the captured store and part identities to the count request alongside its expected balance revision. Compare the supplied identities to the route target before any stock change. Keep the store and part row validation, balance lock, revision check, count and log write within the transaction. A matching numeric revision alone cannot confirm which store the operator originally opened. [Inventory handlers](../../../ams-server/controllers/inventoryController.go#L53), [count transaction](../../../ams-server/maintenance/inventory.go#L15), [row lock and update](../../../ams-server/db/queries/spare_parts.sql#L28)
3. Update maintained clients to submit the captured identities. Once the updated client is available, enforce the requirement on all serving count endpoints and return a refresh-required response to older count forms. Preserve existing inventory reads and usage workflows. A fallback must keep the binding check or pause count adjustments until a compatible build is available.

#### Acceptance evidence

- **Go and PostgreSQL.** Set up two stores with the same part and revision. Reject a count whose captured target disagrees with its route. Verify both balances and change logs. Check that a same-store revision conflict cancels the count, then reopen and verify a new count uses the latest balance. Cover a successful first count from version zero. Exercise missing store or part responses and the normal zero balance.
- **Newman and Playwright.** Use two stores with different counts but the same revision. Open a draft for Store B, press Back and verify that the dialog closes and neither balance changes. Return to Store B and verify a fresh form. Repeat for Count history and include a valid explicit store link, a missing link and an omitted selection. Verify that a request already sent for Store B still targets Store B. Extend the [spare parts API suite](../../../tests/regression/api/spare-parts-inventory.postman_collection.json) and [browser suite](../../../tests/regression/e2e/spare-parts-inventory.spec.ts).
- Require evidence that a stale form cannot change a different store, valid legacy reads still work, and the rollout can reject an old count write without affecting ordinary inventory use. Record the tested commands and runner coverage in the [testing guide](../../../tests/regression/TESTING_GUIDE.md).

#### Effect on earlier and later decisions

The AMS access decision continues to govern who may set counts. Store identity follows the existing permanent store ID across project name changes. The [stock history ordering decision](./22-stock-history.md) can build on the fixed store and part pair for pagination and change order.
