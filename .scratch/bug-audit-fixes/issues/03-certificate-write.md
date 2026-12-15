# Protect published renewals from overlapping certificate edits

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: none

## Question

What may each certificate writer change after a newer issuance has published, and how should a stale editor recover?

Compare a notes-only edit, a full replacement, a legacy file upload and publication against the same base version. Include older requests with no revision and the [newer external number field](../../../ams-server/db/queries/certificates.sql#L120). Which conflicts need a reload, and when is merging safe?

**Proposed phase 1 regression check**

Pause a metadata save after its read, publish a renewal, then resume. Compare file, dates, status, external number, history and inspection state in both the inline and full-page flows. Reverse the order too.

**Planning references**

- [An ordinary metadata edit can roll back a published renewal](../../../docs/audits/bug-audit.md#L367) · High (C1)

## Comments

### 13 December 2026 · Resolution, revised 14 December 2026

A certificate save based on an earlier version is cancelled. Tell the operator to reopen the certificate and try again. A concurrent renewal remains the current record.

#### Write and review behavior

- Expose the certificate's existing renewal revision in the staff edit response. Capture it with the values the operator actually opened in both the standalone and inline forms. A background refresh may identify a conflict but must never silently give an old draft a newer revision. Distinguish the valid revision zero from omission and preserve exact values across the API and browser. [Database revision](../../../ams-server/db/migrations/000052_certificate_issuance.up.sql#L1), [editor baseline](../../../ams-frontend-cloudscape/src/features/assets/CertificateFormPage.tsx#L174), [inline editor](../../../ams-frontend-cloudscape/src/features/assets/EquipmentShowcaseDetails.tsx#L145)
- Compare the expected revision in the same database write that updates the certificate. Return a distinct conflict for a stale revision. Cancel the attempted save and use the existing error feedback to direct the operator to reopen the certificate and try again. Apply only fields the metadata request supplies. An edit limited to metadata must leave the document, dates and stored status intact and must not advance inspection work. Keep existing clear-versus-omit behavior for metadata such as the external number. [PUT and PATCH endpoints](../../../ams-server/routes/protectedRoutes.go#L56), [current PATCH](../../../ams-server/controllers/certificateController.go#L607), [inspection triggers](../../../ams-server/db/migrations/000060_shared_work_orders.up.sql#L41)
- Preserve the existing rule that a generated or external renewal publishes its dates, current document and issuance history together. A direct edit may include unchanged date values for compatibility. Changing a published renewal's dates or replacing its document goes through the renewal workflow. Keep the versioned file-only compatibility path for the initial attachment and any supported replacement on a record without a published issuance. Check the revision again at publication after storage, apply the agreed current-authority checks, and commit the file pointer and legacy audit together. A conflict leaves both untouched. Carry the disposition of staged objects into the storage recovery decision. [Renewal architecture decision](../../../docs/adr/0008-publish-certificate-renewals-with-their-documents.md), [conditional publication](../../../ams-server/db/queries/certificate_issuance.sql#L51), [initial attachment](../../../ams-frontend-cloudscape/src/features/assets/CertificateFormPage.tsx#L261), [legacy upload transaction](../../../ams-server/controllers/certificateController.go#L860)
- Preserve the existing fence in the other direction. If a real edit commits after approval and before publication, a renewal using the earlier revision fails as stale. Keep its approved snapshot and number under the existing recovery rules. A rejected or empty metadata request must not manufacture a new revision. Keep historical issuance data independent of live metadata. [Issuance version check](../../../ams-server/certificateissuance/issuance.go#L251), [number retention decision](../../../docs/adr/0010-allocate-certificate-numbers-on-approval-and-retain-on-retry.md)

#### Compatibility and cutover

1. Add the revision and conflict responses, update the inline and full editors and cover the optional new-certificate attachment. Harden legacy server code during the transition so partial edits update only supplied metadata and the file-only path cannot replace a published issuance. The server needs the revision from the form to establish which state the user opened, so temporary unversioned metadata compatibility ends at cutover.
2. Require the revision on existing-certificate PUT, PATCH and legacy file writes after supported callers can send it. Requests from older clients without a revision receive an explicit refresh-required response. Leave reads and the dedicated renewal endpoints compatible with their existing contracts. Only cut over once there is no serving writer that can bypass conditional updates. A fallback can use a build with the same protections or temporarily disable affected writes. It must not restore an unconditional writer.

#### Acceptance evidence

- **Go and PostgreSQL.** Use controlled transaction ordering for an older PATCH and PUT competing with generated and external publication. Run both orderings and compare current file, dates, status, external number, immutable history and inspection cycle. Include simultaneous metadata edits, a partial or empty edit, revision zero, omitted or stale revisions, and a file-only upload interrupted by publication. Verify a failed upload conflict leaves no false history entry. Apply existing recovery state expectations. Extend the [issuance integration suite](../../../ams-server/generated_renewal_certificates_integration_test.go) and relevant [work-order regression](../../../ams-server/shared_work_orders_integration_test.go).
- **Newman and Playwright.** Cover the conflict contract, ordinary current edits, initial attachment and rejected file or date replacement on a published renewal. In both editors, verify that an intervening renewal cancels the stale save. Reopen the current certificate, re-enter the intended edit and verify it changes only the intended metadata. Use the [renewal API suite](../../../tests/regression/api/generated-renewal-certificates.postman_collection.json) and [renewal browser suite](../../../tests/regression/e2e/generated-renewal-certificates.spec.ts), and add the inline regression in the [showcase suite](../../../tests/regression/e2e/equipment-showcase.spec.ts).
- The cutover gate is evidence that both serving clients submit the revision they actually opened, the server covers every current certificate writer, and mixed-version requests cannot undo published evidence. Record focused tests, runner changes and fallback verification in the [testing guide](../../../tests/regression/TESTING_GUIDE.md).

#### Effect on earlier and later decisions

The earlier AMS access decision governs each writer and the final publication check. Client downloads continue to follow the parent asset's permanent project ID. Carry the version fence into the open decisions for [inspection and issuance history](./04-inspection-history.md), [stable template test identity](./08-template-consistency.md), [renewal evidence](./14-evidence-input.md), [inspection cycle closure](./16-inspection-cycle.md), and [storage recovery](./19-recovery-storage.md). Deliberate certificate type transitions have their own decision. [In-use type changes](./17-type-transitions.md)

### 13 December 2026 · Archive dependency

A version match permits a write only while the certificate and applicable parent equipment are active. If the certificate or equipment was archived, cancel the write and show that the target is archived. Authorized staff can open retained history through the existing history views. The archive decision also limits equipment corrections for certificates with history to a separate certificate. [Preserve inspection and issuance history when equipment changes](./04-inspection-history.md)
