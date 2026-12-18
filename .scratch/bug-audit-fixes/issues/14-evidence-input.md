# Define the evidence required to accept a renewal

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: [Protect published renewals from overlapping certificate edits](./03-certificate-write.md)

## Question

What must the issuer see and confirm before a document can become current and close an inspection?

Consider switching between external and generated sources, retaining an approval identity after changing the file, a corrupt PDF with a valid declared type, a legacy image upload and a blank issuing authority on creation. Which validation belongs to each entry point and what draft survives a failure?

**Proposed phase 1 regression check**

Switch sources twice with a previously selected file. Submit truncated and valid fixtures through legacy and external routes, then check preview, persisted bytes, current dates and inspection state. Test issuing authority length boundaries.

**Planning references**

- [Switching renewal sources hides the file that will be submitted](../../../docs/audits/bug-audit.md#L427) · High (C4)
- [Unreadable evidence can complete an inspection](../../../docs/audits/bug-audit.md#L442) · High (C5)
- [Certificate creation accepts an empty issuing authority until submission](../../../docs/audits/bug-audit.md#L494) · Low (C8)

## Comments

### 13 December 2026 · Resolution

The owner chose to clear the selected external file when switching renewal methods. Returning to external renewal requires a fresh file selection. External confirmation uses the visible file name, signer, issue date and applicable expiry date. AMS checks that the file is readable. Generated renewal keeps its existing preview and approval flow.

#### Selection and validation

- Clear the browser input, selected file and local approval identifier when leaving external renewal. Returning to it shows an empty selection and a disabled confirmation action until a file is selected. Keep the displayed file in sync with the file actually submitted. Changing the file, signer or dates starts a new approval request. A retry of the same unchanged request can reuse its approval identifier. An approval already recorded on the server stays reachable in history and follows the existing recovery rules. [Source selection](../../../ams-frontend-cloudscape/src/features/assets/CertificateDetailPage.tsx#L506), [file change handling](../../../ams-frontend-cloudscape/src/features/assets/CertificateDetailPage.tsx#L140), [repeat request check](../../../ams-server/certificateissuance/external.go#L92)
- Validate the actual file content on the server for both external renewal and the permitted legacy attachment path. Keep PDF, JPEG, PNG and WebP support and the existing 10 MiB limit. Verify the declared type against the file and use bounded structural parsing or decoding to reject empty, corrupt or unreadable files. A plausible file name, header or matching checksum cannot establish readability. Store the original bytes of valid external evidence. Report a validation error at the file input and preserve the issuer's other valid fields so they can select a replacement. [External handler](../../../ams-server/controllers/certificateIssuanceController.go#L185), [approval validation](../../../ams-server/certificateissuance/external.go#L46), [legacy upload validation](../../../ams-server/controllers/certificateController.go#L785)
- A rejected external document leaves the current file, dates, issuance history and inspection status intact. Perform content checks before creating a new approval or storing an upload. Keep file-only attachment distinct from completed issuance. Successful publication still checks the current revision and authority and is the event that completes an inspection. [Inspection completion](../../../ams-server/db/migrations/000060_shared_work_orders.up.sql#L66), [certificate edit decision](./03-certificate-write.md)
- Trim the issuing authority before validating the existing 2–200 character requirement. Show the field error before creation and enforce the same rule for direct API callers. Keep the values entered elsewhere in the form. [Creation form validation](../../../ams-frontend-cloudscape/src/features/assets/CertificateFormPage.tsx#L436), [issuing authority field](../../../ams-server/dto/dto.go#L425)

#### Rollout and regression evidence

1. Enforce readable content on every serving upload route before relying on the client display. Keep existing endpoint and file formats. Preserve existing stored evidence. Document the supported formats and behavior for older pages. A fallback must keep validation or pause affected uploads.
2. In Go and Newman, use readable fixtures for each allowed type. Replace header-only happy-path files in the renewal, legacy upload and shared work-order tests with complete documents, and use the incomplete files for rejection cases. Test empty, oversized, truncated and mislabeled files. Assert rejected files create no approval or file activity and leave the current certificate and inspection unchanged. Cover trimmed authority at blank, short, valid and maximum length boundaries. Verify original external bytes and duplicate approval behavior. [Renewal integration suite](../../../ams-server/generated_renewal_certificates_integration_test.go), [shared work-order integration tests](../../../ams-server/shared_work_orders_integration_test.go), [renewal API suite](../../../tests/regression/api/generated-renewal-certificates.postman_collection.json)
3. In Playwright, switch methods twice after selecting a file, verify the old file is cleared, reselect and confirm the visible signer and dates. Test validation feedback and fresh approval identity after a file change in both the full certificate page and inline Showcase flow. [Renewal browser suite](../../../tests/regression/e2e/generated-renewal-certificates.spec.ts), [Showcase browser suite](../../../tests/regression/e2e/equipment-showcase.spec.ts)

#### Effect on other decisions

The [certificate write decision](./03-certificate-write.md) still protects the current document and allows only the agreed legacy attachments. The [inspection history decision](./04-inspection-history.md) keeps previously issued evidence and recorded approvals reachable. Report unlinked attachment objects through the [upload detection decision](./19-recovery-storage.md).

### 14 December 2026 · Renewal retry verification

Keep the existing Retry action available after a temporary source-read error. A verified revision mismatch remains a stale conflict, and a confirmed missing source remains unavailable for retry. Exercise a timeout and a real conflict through the approval history and confirm that retrying the original request preserves the approval and its reserved number. [A temporary source-read failure disables normal retry](../../../docs/audits/bug-audit.md#L460) · Medium (C6)
