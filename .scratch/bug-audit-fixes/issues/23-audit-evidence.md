# Identify the historical signer details a viewer can rely on

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: [Preserve inspection and issuance history when equipment changes](./04-inspection-history.md), [Detect unlinked AMS and HR/Admin uploads](./19-recovery-storage.md)

## Question

How should upload audit, combined history and downloads display signer details when the live profile changes?

Choose the source for each name, category and organization for a linked issuance and for a legacy upload with limited evidence. How should an unknown historical value appear to current users and older API callers?

**Proposed phase 3 regression check**

Rename and recategorize the signer. Compare the original evidence, audit endpoint, history and downloaded file for generated, external and legacy examples.

**Planning references**

- [Upload audit details change when a competent person's profile changes](../../../docs/audits/bug-audit.md#L475) · Medium (C7)

## Comments

### 14 December 2026 · Resolution

Use the saved issuance snapshot for signer name, organization and qualification where those details were recorded. Display the same evidence in the upload audit and combined history. For file-only uploads and older records, show the historical details supported by the record and label missing signer details **“Signer details unavailable.”** Keep the existing audit response fields and types. Use their empty values for unavailable text and preserve stored identifiers where available. [Current upload audit lookup](../../../ams-server/db/queries/certificates.sql#L250), [issuance history](../../../ams-server/db/queries/certificate_issuance.sql#L77)

Verify an external renewal and a generated certificate after renaming or recategorizing the signer. Check that the API and history show the recorded values and agree with the saved document where it displays those fields. Also check an older upload without a snapshot and an existing API client reading the revised response shape.
