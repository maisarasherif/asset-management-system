# Tie administrator account changes to their audit entries

Status: closed
Labels: wayfinder:grilling
Assignee: maisa
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: [Choose the authority for AMS access and active sessions](./01-access.md)

## Question

What audit evidence must be saved with an administrator's account change, and what should happen if saving the audit entry fails?

**Proposed phase 1 regression check**

Interrupt the audit write during account creation, updates, password reset and deletion. Verify the failed request leaves no partial account or session change.

**Planning references**

- [Successful account changes can have no management audit record](../../../docs/audits/bug-audit.md#L142) · Medium (P7)

## Comments

### 13 December 2026 · Resolution

The owner reversed the earlier choice to let a change succeed after an audit failure. Administrative account creation, updates, deletion and password resets must commit their audit entry and any required session updates in the same database transaction as the account change. If the audit entry cannot be saved, roll back the change and report the failure to the administrator. Verify that a failed audit write leaves the original account and session state intact.

Use the existing audit record to capture the actor, target, action and applicable role changes. Keep credentials and session tokens out of the audit details. On successful deletion, retain the target's recorded audit identity. Keep existing permissions and the API success shape. A successful response means that the account change and its audit entry are both committed. [Audit helper](../../../ams-server/controllers/userController.go#L73), [audit schema](../../../ams-server/db/migrations/000025_super_admin_user_management_audit.up.sql#L4)

Extend the Go integration suite to exercise success and audit failures for create, full and partial update, delete and administrator reset. Verify the API response and the administration UI on failure with Newman and Playwright. A release must preserve this guarantee on every serving account-write path. Use fallback code that keeps the same guarantee or pause the affected writes during rollback. [Existing integration test](../../../ams-server/integration_regression_test.go#L1782), [testing guide](../../../tests/regression/TESTING_GUIDE.md)
