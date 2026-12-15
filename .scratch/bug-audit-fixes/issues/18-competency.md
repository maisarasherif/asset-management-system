# Handle inactive competency rules without widening eligibility

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: [Define a consistent template revision and stable test identity](./08-template-consistency.md)

## Question

What should template authors be able to save when an assigned competency becomes inactive?

Consider two affected components, an unrelated edit and a test with an intentionally empty restriction list. How should the editor display, preserve, remove or replace obsolete rules? What selection is allowed during asset creation and renewal until the author acts?

**Proposed phase 2 regression check**

Disable a category appearing on two components, edit a third and attempt a deliberate replacement. Inspect the configuration, copied restrictions and eligible signers for both issuance paths.

**Planning references**

- [Inactive competency assignments can block unrelated template edits](../../../docs/audits/bug-audit.md#L348) · Medium (T4)

## Comments

### 14 December 2026 · Resolution

Keep existing inactive signer requirements visible and label them **Inactive**. Allow unrelated template changes and allow administrators to resolve the inactive requirements one at a time. Keep each requirement until an administrator explicitly removes or replaces it. Only active categories can be added as new requirements.

- Keep a restricted test restricted when a category becomes inactive. If all assigned categories are inactive, a certificate created from the template can remain pending. Neither generated nor external issuance may proceed until an eligible signer meets the recorded requirements. An empty restriction list means any active category is eligible only when the administrator deliberately clears the requirements and saves that choice.
- A template edit affects future equipment. Existing certificates keep their stored requirements and issued history. Use the current eligibility checks during issuance. When no eligible signer is available, explain which requirement prevents issuance. [Template revision decision](./08-template-consistency.md), [renewal evidence decision](./14-evidence-input.md)
- During rollout, preserve inactive links in reads and writes. A request that cannot distinguish a hidden inactive requirement from an intentional removal must preserve it or get a refresh-required conflict. Continue the standard cancel-and-reopen behavior for stale template saves.

Verify in Go, Newman and Playwright that deactivating a category on two components leaves both requirements visible. Confirm an unrelated edit can save, then replace one requirement and deliberately clear the other. Check that templates and pending certificates preserve restricted categories, that either issuance method rejects an ineligible signer, and that existing certificates keep the rules they were created with.
