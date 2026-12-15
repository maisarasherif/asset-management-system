# Set release boundaries and fallback criteria across the three phases

Status: open
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: [Tie administrator account changes to their audit entries](./06-administration.md), [Align email identity and recovery link lifetime](./07-account-recovery.md), [Set the boundaries for catalog edits and component updates](./12-catalog-writes.md), [Handle inactive competency rules without widening eligibility](./18-competency.md), [Specify truthful scan outcomes and reminder history](./21-scan-results.md), [Choose the authoritative order for stock history](./22-stock-history.md), [Identify the historical signer details a viewer can rely on](./23-audit-evidence.md)

## Question

Once all decisions are settled, which compatible increments can ship independently, and what evidence authorizes each irreversible transition or retirement of an old path?

Use the preceding decisions to order additive schema changes, readers, writers, clients, worker drains and final constraints. Identify boundaries where old writes must be refused, the observable threshold for switching and the last safe fallback. How should a failed gate pause just the affected release?

Before handing off for implementation, read the complete decision set together. Check for conflicts in permissions, record ownership, project references, dates, write ordering, storage and delivery. Trace downstream changes back to the decisions they affect. Reopen affected tickets and update dependencies where the proposed sequence changes earlier commitments. Return to this ticket once those decisions are settled and any remaining questions in the map are cleared.

**Proposed phase 3 regression check**

The implementation plan must trace each in-scope audit finding to a fix or a verification step, name the Go, Newman and Playwright checks to run, and specify mixed-version, upgrade and fallback evidence to collect. Account for dependencies inherited through other decisions. Collect the required results during implementation and release validation.

**Planning references**

- [Asset Management System bug audit](../../../docs/audits/bug-audit.md)
- [Regression testing guide](../../../tests/regression/TESTING_GUIDE.md)
- [Isolated regression runner](../../../tests/regression/run-vps-isolated-tests.sh)

## Comments

### 14 December 2026 · Proposed release procedure

Finish the planning review first. Then implement related fixes in batches that can be tested and deployed independently. Confirm whether a batch can ship once its own checks and prerequisites pass, even while later batches in the same phase are still being implemented.

1. **Access and integrity.** Start with AMS access, project identity and their shared authorization paths. Add compatible data and API fields before switching authority or requiring current forms. Exercise both old and new clients and verify confirmed links, suspended access and unchanged permissions for ordinary users. Switch all client authorization readers together. For write protection, pair each stricter server check with its maintained form and prove that stale submissions leave existing data and history intact.
2. **Dates, jobs and stock.** Roll out business-date rules before relying on them for inspection or reminder cutover. Verify renewal and inspection changes together. Confirm every serving HR/Admin email worker uses current recipients before relying on removal. Add the stock history field before all stock writers begin populating it and verify cancellation returns, including partial returns. Use the unlinked-file report without write access.
3. **History and release verification.** Verify historical signer details and run the combined acceptance checks. Trace each of the 49 included findings to its ticket and recorded evidence. For any covered behavior already fixed in the implementation revision, demonstrate it and fill any regression test gap. Rehearse a fresh install and upgrade from the supported previous schema.

Before a batch ships, record passing checks for its prerequisites and affected workflows, including compatible mixed versions where relevant. Remove old paths only once all serving callers are compatible and a fallback has been tested. Fallback preserves the authorization and write rules already in force. If a fallback cannot preserve those rules, pause the affected operation and leave independent batches available to continue. The administrator startup and HR/Admin ClickUp decisions stay deferred for separate review.
