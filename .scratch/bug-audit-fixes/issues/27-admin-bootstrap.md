# Decide what startup may do to the original administrator account

Status: open
Labels: wayfinder:grilling
Assignee: maisa
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: [Choose the authority for AMS access and active sessions](./01-access.md)

## Question

When should AMS use the configured administrator credentials, and how should an authorized operator recover access if no administrator can sign in?

Today, startup can reset an existing account's password, reactivate it or restore its Super Admin role. Decide which actions belong to first setup, ordinary restarts and deliberate recovery. Consider a suspended account, a changed password and two server instances starting together. [Startup call](../../../ams-server/main.go#L59), [administrator setup](../../../ams-server/controllers/userController.go#L879)

**Proposed phase 1 regression check**

Use isolated databases to exercise first setup, consecutive restarts, concurrent startup and the agreed recovery path. Compare the account's password, role, suspension and session state before and after each operation.

**Planning reference**

- [A restart undoes account changes to the seeded administrator](../../../docs/audits/bug-audit.md#L63) · High (P2)

## Comments

### 13 December 2026 · Deferred

The owner will resolve this separately later. Keep it open as a separate follow-up outside the current release plan.

Any account lookup or credential change follows the [email identity and recovery decision](./07-account-recovery.md). An administrative account change follows the [audit decision](./06-administration.md).
