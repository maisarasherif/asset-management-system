# Protect completed service cycles and repeated quarantine reports

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: none

## Question

How should a plan editor detect automatic advancement, and what should a second red tag contribute to an already open hold?

An order due at 100 hours is completed at 125. Another editor submits the old threshold with a new title. Separately, a second technician reports a different reason without linking a job. Which events, reasons and blockers must an administrator see before release, including automatic holds?

**Proposed phase 1 regression check**

Verify that saving an older title edit cannot start another completed cycle. Race tagging with release, with and without linked work. Check the release decision and the operator-visible record of each report.

**Planning references**

- [A stale plan form can reopen maintenance immediately after completion](../../../docs/audits/bug-audit.md#L600) · High (W1)
- [A second manual red tag silently loses the new reason](../../../docs/audits/bug-audit.md#L616) · High (W2)

## Comments

### 13 December 2026 · Resolution, revised 14 December 2026

The owner confirmed that when completed service advances a plan, the updated schedule stays in effect. AMS cancels a save from the old form and tells the operator to reopen the plan and try again. For equipment already on hold, keep one open hold for that target and record every red-tag report. Before release, administrators must see each reason, who reported it and when, including reports that have no linked work order.

#### Completed service and plan edits

- Give each plan a revision that changes when a work order advances its schedule or an operator changes the plan. Capture the revision with the displayed thresholds. Under the existing asset lock, compare that revision before writing or evaluating whether another order is due. A stale request changes neither threshold and creates no order, hold or notification. Cancel the stale save and tell the operator to reopen the plan and try again. A title-only edit started from the reopened form preserves the advanced thresholds. [Plan editor](../../../ams-frontend-cloudscape/src/features/maintenance/RoutinePlansPage.tsx#L48), [plan save and advancement](../../../ams-server/maintenance/plans.go#L69), [completion transaction](../../../ams-server/maintenance/work_orders.go#L122)

#### Quarantine reports and release

- Append each distinct report to the open hold with its reason, reporter, time and optional linked work order. Label scanner-created reports as automatic and show their source order when available. Preserve the original reason and attribution for existing holds, without filling in missing reports or inventing a reporter. Keep the existing meaning of whole-equipment and component holds and the existing rules for linked work orders. [Tag handling](../../../ams-server/maintenance/quarantine.go#L14), [automatic hold](../../../ams-server/maintenance/plans.go#L141), [hold and blocker queries](../../../ams-server/db/queries/maintenance_quarantine.sql#L2)
- Show all reports and current blockers in the release dialog. Require the administrator to release against the report revision they reviewed. Under the same asset lock, recheck that the hold is still open, the report revision still matches and linked work is resolved. If a new report arrives, including a report without a linked job, cancel the stale release and tell the administrator to reopen it before trying again. A concurrent red-tag report is added as a separate entry. If release commits first, a later tag opens a new hold with its own history. Preserve the existing administrator-only release and required release notes. [Release transaction](../../../ams-server/maintenance/quarantine.go#L50), [release dialog](../../../ams-frontend-cloudscape/src/features/maintenance/QuarantineZonePage.tsx#L61)

#### Rollout and regression evidence

1. Add plan and hold revisions and report history while preserving established read formats. Upgrade the plan editor and release dialog to submit their reviewed revisions. Require them on all serving plan-update and release endpoints before relying on the new guards. An older client gets a reload message once enforcement begins. Keep compatible reads and preserve captured reasons during upgrade. Fallback must keep the guards or pause plan updates and releases.
2. In Go and PostgreSQL, open a 100-hour plan, complete service at 125 hours and verify the next interval advances to 225. Reject the older edit and ensure the completed order stays closed with no replacement order, hold or notice created by that request. Exercise both transaction orders and the calendar equivalent. Record two reports with different reasons, including an unlinked report, and race the second report with release. Verify report retention, the release conflict and the new-hold case. [Existing maintenance tests](../../../ams-server/maintenance_integration_test.go#L24), [existing release race](../../../ams-server/maintenance_integration_test.go#L286)
3. In Newman and Playwright, verify stale-save cancellation, the reopening message, new schedule visibility, report attribution, automatic and manual reports, blockers and stale-release feedback. Extend the [maintenance API suite](../../../tests/regression/api/routine-maintenance.postman_collection.json) and [browser suite](../../../tests/regression/e2e/routine-maintenance.spec.ts).

#### Effect on earlier and later decisions

The [project assignment decision](./02-project-identity.md) continues to govern deployment while a hold is open. The [archive decision](./04-inspection-history.md) preserves the handling of active holds and work.
