# Detect unlinked AMS and HR/Admin uploads

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: [Preserve inspection and issuance history when equipment changes](./04-inspection-history.md), [Define conflict handling for HR renewals and corrections](./09-hr-concurrency.md), [Define the evidence required to accept a renewal](./14-evidence-input.md)

## Question

How can staff identify files left in private storage after an attachment workflow is cancelled or fails?

**Planning references**

- [Failed attachment workflows leave private objects without a cleanup path](../../../docs/audits/bug-audit.md#L838) · Medium (H6)

## Comments

### 14 December 2026 · Rechecked upload and save ordering

Generated and external certificate issuance verifies stored bytes before publishing. The gap is in separate uploads. The HR/Admin form waits for the upload to succeed, then makes another request to save the record. If that second request fails, the uploaded file can remain unattached. The current HR/Admin purge path starts from files linked to a record being permanently deleted. The legacy AMS attachment route also uploads first and then commits the file link and audit in the database. A failed database write can leave the uploaded bytes behind. [Issuance verification](../../../ams-server/certificateissuance/issuance.go#L302), [HR/Admin form save](../../../ams-frontend-cloudscape/src/features/hr-admin/RecordEditorModal.tsx#L151), [HR/Admin purge caller](../../../ams-server/controllers/hrAdminLifecycle.go#L229), [legacy attachment](../../../ams-server/controllers/certificateController.go#L851)

This review covered application code. Any storage-bucket lifecycle configuration remains unverified.

### 14 December 2026 · Resolution

Use a read-only check that lists older objects under the existing AMS and HR/Admin attachment prefixes and compares their keys with saved references. Protect current certificate files, upload history, every issuance state and all HR/Admin document versions, including archived history. A standalone HR/Admin upload registration does not by itself mean a file was attached. Allow time for an upload and its save to finish before listing candidates. A failed listing or reference query fails the check. The result is a report for review. Existing upload paths and the [certificate write decision](./03-certificate-write.md) apply. [Attachment keys](../../../ams-server/utils/storage.go#L114), [AMS reference checks](../../../ams-server/db/queries/certificate_issuance.sql#L121), [HR/Admin attachment references](../../../ams-server/db/queries/hr_admin_lifecycle.sql#L40)

Verify on isolated fixtures that the report finds aged uploads left by failed AMS attachment and HR/Admin save or registration. Check that recent objects, archived evidence and files retained for issuance recovery are omitted. The separate [renewal evidence decision](./14-evidence-input.md) covers classifying transient source-read failures.
