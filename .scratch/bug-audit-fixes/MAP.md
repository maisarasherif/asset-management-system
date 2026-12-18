# Plan the Asset Management System bug fixes

Status: open
Labels: wayfinder:map
Assignee: unassigned
Created: 2026-12-13

## Destination

Agree on a phased implementation plan for the in-scope findings in the [Asset Management System bug audit](../../docs/audits/bug-audit.md). Each in-scope finding needs a prevention or verification path, dependencies, regression evidence to collect, a compatible rollout and an explicit point at which the old behavior can be retired.

## Notes

The owner confirmed prevention across all severities, access and data integrity first across modules, staged compatibility and verification of fixes already present. The phases below describe the proposed implementation order once planning is complete.

The 14 December 2026 decision simplifies edit conflicts across the map. Compare the saved revision in the database write. If it has changed, cancel the save and tell the operator to reopen the item and try again from the current record. Use existing error feedback. A retry starts from the reopened form with the current revision. This supersedes the earlier draft recovery, side-by-side review and component field-merge decisions. Red-tag reports remain separate entries on the same hold. If a new report arrives while an administrator is reviewing the release, cancel the stale release and keep all reports.

Implementation starts after all in-scope decision tickets are resolved, the remaining questions in this map are cleared, and the final review confirms that the decisions work together. When resolving a ticket, check whether it changes an earlier decision, dependency, regression expectation or rollout step. If it does, link the affected ticket, preserve its dated decision history and reopen it for any decision that still needs agreement. Update the map index and dependent tickets when the revised decision is settled.

| Proposed phase | Outcome | Evidence required for cutover |
|---|---|---|
| 1 · Protect access and writes | Keep permissions, recipients, project and store identity, current evidence, history and safety holds correct through edits and retries. | Prove access changes, concurrent saves, navigation and deletion races on isolated fixtures. Demonstrate safe behavior for mixed client versions before enforcing new writes or retiring legacy identity lookups. |
| 2 · Keep obligations consistent | Apply compatible rules for validity, eligibility, document handling, inspections, schedules and delivery across products. | Exercise boundary dates, interrupted publication, duplicate work and delayed jobs. Demonstrate how old job payloads drain or are held safely before switching producers and removing compatibility paths. |
| 3 · Verify views and release readiness | Reconcile list, report, history and navigation behavior with the authoritative records. Verify all earlier phases together. | Compare UI, API and persisted results, including a fresh install and an upgrade from the supported prior schema. Require a disposition and regression result for each finding and a tested fallback before retiring old readers. |

- Use the [decision tickets](./issues/) to locate one of the 49 in-scope findings by its original audit code or title. Phase 1 covers 32 findings, phase 2 covers 16 and phase 3 covers one plus the release decision. Once the full plan is settled, implementation can proceed in stages, with each release subject to the applicable phase checks.
- The source audit lives locally under a Git-ignored directory. Keep the 12 December 2026 copy available at the linked path when sharing this map. Each ticket includes enough context to discuss its decision independently.
- Recheck the affected paths against the implementation revision. The audit used `d5dbb9a`. Planning used `8157702`, including equipment migrations through 000067. A change in source merits verification. Count it as covered once the check demonstrates the intended behavior and any test gaps are closed.
- In each resolution record the agreed behavior, affected callers and data, ordering, mixed-version behavior, regression expectations, cutover evidence and fallback. Identify an unsafe legacy request explicitly. Decide how callers recover without reviving a stale or unauthorized write. Use new migrations and compatible transitions for existing installations. Escalate ambiguous data before cutover.
- Use [domain vocabulary](../../CONTEXT.md) and [architecture decisions](../../docs/adr/) for product boundaries, version history, issuance and signer rules. Consult Wayfinder each session and use grilling and domain-modeling for human decisions. Follow the [local tracker](../../docs/agents/issue-tracker.md) for claims and dependencies. Resolve one decision per later session and index its dated resolution here by title.
- Plan dedicated Go, Newman and Playwright coverage for each changed workflow under the [development rules](../../rules.md) and [testing guide](../../tests/regression/TESTING_GUIDE.md). Include an isolated PostgreSQL race or migration check where relevant, review [runner coverage](../../tests/regression/run-vps-isolated-tests.sh), and specify the test handoff and evidence required before rollout. The proposed checks are future acceptance criteria.

## Decisions so far

<!-- Add one title-linked summary per closed decision. Keep the resolution on its ticket. -->

- [Choose the authority for AMS access and active sessions](./issues/01-access.md) — Switch ordinary AMS permissions to Product Access in one release and sign out suspended accounts on the next protected response. The [consolidated user management plan](./hr-admin-user-management-and-p3.md) gives each product administrator control over ordinary users in that product and reserves administrator accounts for Super Admin.
- [Decide how project assignments survive renames and name reuse](./issues/02-project-identity.md) — Permanent project IDs determine assignments. Older forms can save ordinary edits and must refresh before changing a project.
- [Protect published renewals from overlapping certificate edits](./issues/03-certificate-write.md) — Certificate writes check the revision the editor opened. A stale save is cancelled and the operator must reopen the certificate.
- [Preserve inspection and issuance history when equipment changes](./issues/04-inspection-history.md) — Archive certificates on their original component and exclude them from active tracking and reminders. Protect retained history from parent deletion and resolve unfinished approvals and cleanup before archive.
- [Keep a stock adjustment bound to its store and part](./issues/05-stock-target.md) — Changing stores closes the count form and discards its draft. Each save stays bound to the store and part the operator opened.
- [Tie administrator account changes to their audit entries](./issues/06-administration.md) — Account changes, required session updates and their audit entries commit together.
- [Align email identity and recovery link lifetime](./issues/07-account-recovery.md) — Match emails without case sensitivity, review existing duplicates and invalidate older links and sessions on credential changes.
- [Define a consistent template revision and stable test identity](./issues/08-template-consistency.md) — Cancel stale saves and apply updated templates only to newly created equipment.
- [Define conflict handling for HR renewals and corrections](./issues/09-hr-concurrency.md) — Cancel stale saves and prevent open editors from changing archived records.
- [Protect completed service cycles and repeated quarantine reports](./issues/10-maintenance-writes.md) — Protect advanced service schedules from stale edits and keep each red-tag report available for release review.
- [Keep HR reminder email recipients current](./issues/11-delivery-destinations.md) — Send pending HR/Admin emails to the current recipient list and keep reminder timing edits separate from delivery settings.
- [Set the boundaries for catalog edits and component updates](./issues/12-catalog-writes.md) — Share category names across catalogs, keep placement local and cancel stale component saves.
- [Protect equipment classification and verify whole-equipment identity](./issues/13-equipment-identity.md) — Block deletion of in-use types and keep the visible certificate-record choice tied to the whole machine for maintenance.
- [Define the evidence required to accept a renewal](./issues/14-evidence-input.md) — Clear file selection when the renewal method changes and validate uploaded evidence before publication.
- [Set the business date and month-end rules across products](./issues/15-calendar.md) — Clamp month-end suggestions and keep certificates valid through their expiry date in Dubai.
- [Choose how publication closes an inspection cycle](./issues/16-inspection-cycle.md) — Close the prior inspection by ID, open a separate one immediately if due, and catch up when a scan crosses Dubai midnight.
- [Decide how in-use certificate and compliance types may change](./issues/17-type-transitions.md) — Create a new type to change renewal behavior or subject kind. Existing records keep their original rules.
- [Handle inactive competency rules without widening eligibility](./issues/18-competency.md) — Keep inactive requirements visible, allow unrelated edits and require an eligible signer before issuance.
- [Detect unlinked AMS and HR/Admin uploads](./issues/19-recovery-storage.md) — Report older attachment objects with no saved references using existing storage keys and database records.
- [Specify truthful scan outcomes and reminder history](./issues/21-scan-results.md) — Show incomplete scans and queue counts, preserve the original expiry in reminder history, and schedule an expiry-day reminder only for explicit zero.
- [Choose the authoritative order for stock history](./issues/22-stock-history.md) — Show changes in the order they took effect and credit only parts physically returned when cancelling a work order.
- [Identify the historical signer details a viewer can rely on](./issues/23-audit-evidence.md) — Show signer details recorded at issuance and label missing historical details as unavailable.

## Not yet specified

- Some transitions may leave a mix of clients, cached forms or queued payloads that the chosen compatibility mechanisms cannot safely interpret. Revisit the specific exceptions once the relevant contracts are known.
- Revisit the final release boundaries if the agreed database constraints, worker deployment order or regression evidence require a smaller cutover. Record newly exposed decisions as children when they can be stated precisely.

## Out of scope

- The owner removed delivery retry and dispatch eligibility from this plan. The audit retains the findings for [corrected destinations](../../docs/audits/bug-audit.md#L914), [obsolete queued reminders](../../docs/audits/bug-audit.md#L931) and [duplicate delivery on retry](../../docs/audits/bug-audit.md#L949).
- The owner removed [opening shared Equipment Showcase links](../../docs/audits/bug-audit.md#L247) from this plan.
- The owner removed [preserving special characters in tracker PDFs](../../docs/audits/bug-audit.md#L582) from this plan.
- The owner removed [the original administrator at startup](../../docs/audits/bug-audit.md#L63) from this plan.
- [HR/Admin ClickUp destinations](./issues/28-hr-clickup-destinations.md) remain deferred for separate review.
- Retrospective repair campaigns, reconstruction of missing history, bulk reassignment, replay of past reminders and production data cleanup. Planning includes preservation of existing valid data and safe handling of ambiguous cases during migration.
- Executing fixes, modifying application code, running live regression suites and deploying changes during charting. The separately documented legacy maintenance cutover is outside the 56 findings.
