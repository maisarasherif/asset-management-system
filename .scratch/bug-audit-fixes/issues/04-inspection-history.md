# Preserve inspection and issuance history when equipment changes

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: [Protect published renewals from overlapping certificate edits](./03-certificate-write.md)

## Question

When may a certificate be moved or removed if it has a completed inspection, a pending approval or an unissued stored file?

Consider direct deletion, a component or [Diving Systems asset](../../../ams-frontend-cloudscape/src/features/assets/AssetsDirectoryPage.tsx#L207) cascade, reassignment and a failed publication. Which references must remain reachable for history, retry, abandonment and cleanup? Identify what blocks deletion and what can be archived while older callers still offer Delete.

**Proposed phase 1 regression check**

Move or delete a certificate through each parent path with a completed cycle and a separate failed approval. Check original target, audit and download access, retry, retained number and cleanup eligibility.

**Planning references**

- [Deleting the source strands failed approvals and their files](../../../docs/audits/bug-audit.md#L406) · High (C3)
- [Completed inspection history can move to another asset or disappear](../../../docs/audits/bug-audit.md#L650) · High (W4)

## Comments

### 13 December 2026 · Resolution

The owner chose to archive a certificate, component or asset that has inspection or issuance history. Authorized AMS staff can still open its history and download retained evidence. A certificate issued for the wrong equipment stays with the original equipment and gets an archive reason. Staff create a separate certificate for the correct equipment and may link it as the correction. The replacement follows the normal issuance rules and gets its own identity and history.

#### Archive, delete and correct

- Treat archive as an explicit AMS lifecycle action with a reason, actor and timestamp. An archived parent takes its descendants out of active use while keeping their rows and links. Reserve hard deletion for unused records without work, document or issuance history that pass existing dependency checks. Apply the protection to direct certificate deletion, parent deletion and reparenting by either certificate edit endpoint. Legacy clients that send Delete for a protected record receive a clear conflict directing them to Archive. [Current certificate deletion](../../../ams-server/controllers/certificateController.go#L542), [parent cascade](../../../ams-server/db/migrations/000014_add_uuid_shadow_foreign_keys.up.sql#L290), [maintenance delete guard](../../../ams-server/controllers/maintenanceController.go#L50)
- If an approval is waiting, processing or failed, show the blocking certificate and approval and keep the recovery route available. Staff must finish or explicitly abandon the approval and complete any required cleanup of its unissued file before archiving. Keep the abandoned approval's audit record and reserved number. Archive does not delete any stored evidence. Preserve the existing process for maintenance work and active quarantine holds. When retiring an inspection without issuance is appropriate, use a recorded cancellation with a reason. Only successful issuance can mark one completed. Apply the inspection cancellation rules recorded below. [Recovery](../../../ams-server/certificateissuance/recovery.go#L57), [cleanup state](../../../ams-server/db/migrations/000054_certificate_issuance_recovery.up.sql#L5), [work order lifecycle](../../../CONTEXT.md#L163)
- Keep the original asset and component identifiers, recorded labels, work-order number, status, dates and issuance link in completed inspection history. Snapshot the original equipment in future inspection history so an operational rename cannot rewrite historical labels. For existing history, use captured issuance details where available and mark unavailable historical details explicitly. Completed issuance documents and legacy uploaded evidence remain linked to their original history. Correcting the equipment association uses a separately issued certificate and a clearly labeled cross-reference. [Current work-order view](../../../ams-server/db/migrations/000060_shared_work_orders.up.sql#L83), [issuance snapshot](../../../ams-server/certificateissuance/preview.go#L43), [history contract](../../../CONTEXT.md#L193)
- Use archive-aware staff history views and keep existing AMS role checks for reads and downloads. Remove archived records from active registers, client portal views, renewal and inspection candidate lists, and routine reminder candidates as appropriate. Keep their history searchable by original equipment or work-order identity. Project ownership follows the existing project ID decision. Moving an asset to a different project or renaming it leaves recorded history attached to the same equipment. [Current history API](../../../ams-server/controllers/certificateIssuanceController.go#L239), [project identity decision](./02-project-identity.md)

#### Rollout

1. Add the archive state and history fields without repurposing current availability or certificate expiry status. Preserve immutable evidence already captured. Review affected reads and dependencies in the shared work-order register, asset and certificate workspaces, client portal, schedulers and file endpoints.
2. Install database-backed protection for all deletion and reparent paths before enabling archive controls. Serialize archive and destructive operations with approval, publication and recovery. Reject a losing operation with a conflict and preserve the winning operation's data. Complete archive changes and audit writes atomically. Use the certificate revision decision so an open editor cannot overwrite an archived or corrected record. [Existing issuance reference](../../../ams-server/db/migrations/000052_certificate_issuance.up.sql#L17), [certificate write decision](./03-certificate-write.md)
3. Enable archiving after supported clients and serving instances can honor its visibility and write guards. Older clients may still receive the legacy delete conflict. If a rollout fails, keep the deletion and reparent protections while pausing archival actions, or use a build that already honors archive state.

#### Acceptance evidence

- **Go and PostgreSQL.** Exercise direct and cascading operations through all three record types. Cover an unused record, one with completed work, one with a legacy upload and one with a failed approval whose file awaits cleanup. Race archive and delete against approval and publication in both orders. Check the work-order identity, original equipment, issuance number, audit reason, retained file and current scan eligibility.
- **Newman and Playwright.** Verify the legacy Delete conflict, staff Archive action, linked blocking approval, staff history and downloads after archive, and the absence of archived records from client views. Create a replacement after correcting the equipment association and verify separate IDs and histories. Extend the [generated renewal suite](../../../tests/regression/api/generated-renewal-certificates.postman_collection.json), [shared work-order suite](../../../tests/regression/api/shared-work-orders.postman_collection.json) and corresponding [renewal](../../../tests/regression/e2e/generated-renewal-certificates.spec.ts) and [work-order](../../../tests/regression/e2e/shared-work-orders.spec.ts) browser coverage.
- Require an isolated upgrade and fallback rehearsal, active versus historical read parity, and evidence that no serving path can remove referenced evidence before enabling archive actions. Use the [testing guide](../../../tests/regression/TESTING_GUIDE.md) for the dedicated test handoff.

#### Effect on earlier and later decisions

AMS access and project assignment rules continue to govern operations on live records. The closed [certificate write decision](./03-certificate-write.md) records the archive write guard. The [upload detection decision](./19-recovery-storage.md) protects files referenced by archived records.

### 14 December 2026 · Inspection cancellation confirmed

Archiving cancels any affected open or in-progress inspection in the archive transaction once unfinished approvals and required file cleanup are resolved. The archive reason is recorded in the inspection history. Completed inspections keep their issuance links. [Inspection cycle decision](./16-inspection-cycle.md)
