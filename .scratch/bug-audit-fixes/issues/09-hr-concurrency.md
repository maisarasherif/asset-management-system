# Define conflict handling for HR renewals and corrections

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: none

## Question

What evidence of freshness must HR/Admin send when renewing a Compliance Record, correcting a document number or editing a Compliance Subject?

Distinguish a new version from a correction to the same version and an intervening subject archive. Compare directory renewal with the current-version editor. How should existing clients report a conflict and load a fresh version for the next edit?

**Proposed phase 1 regression check**

Use two operators for renewal and number correction, then race an archive with an open person, vehicle and company form. Compare current document, history, subject state, queue and matrix.

**Planning references**

- [Renewing from a stale directory can supersede newer evidence](../../../docs/audits/bug-audit.md#L771) · High (H2)
- [Two document-number corrections can overwrite each other](../../../docs/audits/bug-audit.md#L806) · Medium (H3)
- [An open subject editor can change archived records](../../../docs/audits/bug-audit.md#L821) · Medium (H4)

## Comments

### 13 December 2026 · Resolution, revised 14 December 2026

If another person saves first, HR/Admin cancels the stale save and tells the operator to reopen the record and try again. If the target record or its person, vehicle or company has been archived, cancel the save and explain that the target is archived.

#### Record, correction and subject writes

- Directory renewal, current-version edit and document-number correction compare the version ID and an exact revision captured when the editor opened. Fetch the document number and other displayed values from the same version as the revision. A background refresh must never replace the revision behind an unsaved draft. Check the revision under the record lock before writing. A competing renewal or an in-place correction can both make a draft stale. [Existing edit check](../../../ams-server/controllers/hrComplianceEditController.go#L85), [directory renewal submission](../../../ams-frontend-cloudscape/src/features/hr-admin/RecordEditorModal.tsx#L165), [number correction](../../../ams-server/controllers/hrTrainingMatrixController.go#L88)
- Preserve the existing distinction between a new version and a correction. Renewal creates a version and preserves its predecessor. Editing dates or the file also creates a version. A number, authority or notes correction can update the current version in place and advance its revision. Bind person, vehicle and company edits to the subject revision too. Write only if the target is still active and the revision matches. Keep the existing requirement to archive linked active compliance records before archiving their subject. Serialize the active checks with archive and deletion so a stale form cannot modify archived history. [Version rules](../../../ams-server/controllers/hrComplianceEditController.go#L96), [subject update SQL](../../../ams-server/db/queries/hr_admin.sql#L97), [archive rules](../../../ams-server/controllers/hrAdminLifecycle.go#L116)
- Use the existing error feedback for conflicts. Reopening an active record loads the latest version, including the current document. A failed attempt never attaches a staged replacement document to the official record. The upload can appear in the unlinked-file report once it is old enough. For an archived target, send the operator to read-only history if they have access. [Upload and save flow](../../../ams-frontend-cloudscape/src/features/hr-admin/RecordEditorModal.tsx#L151), [upload detection decision](./19-recovery-storage.md)

#### Rollout and regression evidence

1. Expose compatible revision fields on the existing read routes. Update all HR/Admin forms and maintained callers to carry their original revisions. Enforce the archive guard on every write route. Once the supported callers can submit revisions, reject older unversioned writes with a clear instruction to reopen the form. A fallback must keep both archive and revision checks or temporarily pause affected writes.
2. In Go and PostgreSQL, race two directory renewals, two number corrections on the same version, and an update against archival for people, vehicles, companies and compliance records. Include interactions with the existing version editor. Verify the winning file, version, document number, history and subject state. The rejected submission must not create a new official version or enqueue a reminder. [HR/Admin integration tests](../../../ams-server/hr_admin_integration_test.go), [training matrix integration tests](../../../ams-server/hr_training_matrix_integration_test.go)
3. In Newman and Playwright, verify the stale submission is cancelled, the message directs the operator to reopen an active record, and a fresh save uses the latest version. Check the archive message and read-only history. Verify that the renewal queue and training matrix reflect the committed values. Include stale and missing revisions and role coverage. [HR/Admin API suite](../../../tests/regression/api/hr-admin-product.postman_collection.json), [HR/Admin browser suite](../../../tests/regression/e2e/hr-admin-product.spec.ts)

#### Effect on other decisions

This uses the same cancel-and-reopen behavior as the [certificate edit decision](./03-certificate-write.md) and applies it to the HR/Admin record and subject models. The [AMS inspection history decision](./04-inspection-history.md) applies to AMS equipment and certificates. Carry these HR/Admin write guards into [compliance type transitions](./17-type-transitions.md) and the disposition of unattached uploads into [storage recovery](./19-recovery-storage.md).
