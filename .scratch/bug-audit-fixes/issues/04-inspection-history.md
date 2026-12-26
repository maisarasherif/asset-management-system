# Preserve inspection and issuance history when equipment changes

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: [Protect published renewals from overlapping certificate edits](./03-certificate-write.md)

## Decision

W4 and C3 introduce Archive for AMS certificates only. Staff use Create and Archive to manage a certificate's lifecycle. Assets and components keep their existing removal actions and gain history protections. Both fixes remain planned.

- **Fixed component assignment.** The certificate keeps the component it was created on for its lifetime. PUT and PATCH reject a changed component and accept the same component on an otherwise permitted edit. To correct a wrong assignment, archive the old certificate on its original component and create a new certificate on the correct component with its own ID and history.
- **Archived certificates stay visible.** Keep the certificate in the original component's list as a dimmed row with a readable **Archived** label. Record who archived it, when and why. Authorized staff can view its inspection and issuance history and download retained evidence, including legacy uploads. Preserve the original work-order number, dates, status and issuance link. Use reliable historical details where available and mark missing details as unavailable.
- **Active tracking and reminders.** Exclude archived certificates from active certificate lists, expiry counts, renewal candidates and inspection scans. Skip certificate reminders already queued if the certificate is archived before dispatch. Prevent ordinary edits, file replacement and renewal after archive. During archive, mark open or in-progress inspections Cancelled and record the reason, actor and time. Completed inspections and issued files stay available through history.
- **Protect the original component and asset.** Block hard deletion of certificates through the normal certificate workflow so callers use Archive. Block permanent deletion of a component that has archived certificates or retained inspection or audit history, including through its parent asset. Equipment without protected records can still be deleted when existing dependency checks pass. Enforce the retention rules in PostgreSQL so parent deletes cannot bypass them.
- **C3 approval check.** Block Archive and deletion through a parent while an affected approval is waiting, processing or failed, or while an abandoned approval still requires storage cleanup. Identify the blocking certificate and approval and keep the existing recovery actions available. Staff finish or abandon the approval and complete any required cleanup of an unissued file before retrying Archive. Preserve abandoned approval records and reserved numbers. Archive retains stored evidence.

The [original W4 finding](../../../docs/audits/bug-audit.md#L616) and [original C3 finding](../../../docs/audits/bug-audit.md#L406) describe the legacy behavior. The [certificate edit decision](./03-certificate-write.md) and the [inspection cycle decision](./16-inspection-cycle.md) govern concurrent saves and scans.

## Rollout

1. Rehearse the upgrade from schema 71 with populated inspection, issuance and upload history. Preserve existing references and historical evidence.
2. Deploy the database protections, certificate Archive action and archive-aware tracking and reminder checks together. Serialize archive and parent removal with approval creation, publication, recovery and inspection scanning. A form opened before archive must fail to save afterward. Apply existing AMS access rules to retained history and downloads.
3. For fallback, keep the database protections and pause archive actions or affected processing if the serving build cannot honor archived state.

## Planned verification

- **Go and PostgreSQL.** Test fixed assignment through PUT and PATCH, ordinary edits before archive, archive with open and completed inspections, parent deletion conflicts and stale writes after archive. Race archive against approval, publication and scans in both orders. Verify active counts, scan results and queued reminders exclude archived certificates. Exercise failed unissued-file cleanup and a successful retry.
- **Newman.** Check same-component updates, changed-component conflicts, retained history and downloads, active results after archive, parent deletion conflicts and the C3 blocker and recovery responses. Extend the [shared work-order collection](../../../tests/regression/api/shared-work-orders.postman_collection.json) and [certificate renewal collection](../../../tests/regression/api/generated-renewal-certificates.postman_collection.json).
- **Playwright.** Archive a certificate and verify the dimmed Archived row on the original component, its retained work-order history and its absence from active expiry tracking. Create a replacement on another component and confirm both histories remain separate. Verify the unfinished-renewal message and recovery flow before retrying Archive. Extend the [shared work-order spec](../../../tests/regression/e2e/shared-work-orders.spec.ts) and [certificate renewal spec](../../../tests/regression/e2e/generated-renewal-certificates.spec.ts).
