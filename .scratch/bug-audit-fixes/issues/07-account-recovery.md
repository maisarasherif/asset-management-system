# Align email identity and recovery link lifetime

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: [Choose the authority for AMS access and active sessions](./01-access.md)

## Question

Which email comparisons identify one account, and which identity or credential changes invalidate recovery links and sessions?

Resolve case variants across login, creation, email correction, seeding and recovery. How should ambiguous legacy identities be handled without guessing ownership? Define the winner for simultaneous requests and a delayed message after an administrator changes credentials.

**Proposed phase 1 regression check**

Race two recovery requests, then race redemption with an email or password change. Test both spellings, an old link and a session invalidation failure. Check audit consistency.

**Planning references**

- [Login and password recovery disagree on email identity](../../../docs/audits/bug-audit.md#L111) · Medium (P4)
- [Outstanding recovery emails survive identity and password changes](../../../docs/audits/bug-audit.md#L95) · High (P5)
- [Concurrent password recovery requests can both remain current](../../../docs/audits/bug-audit.md#L128) · Medium (P6)

## Comments

### 13 December 2026 · Resolution

The owner confirmed that email matching ignores letter case, existing duplicates stay separate for administrator review, and only the newest password reset link remains valid. Changing an account's email or password invalidates its existing reset links and signs out its existing sessions.

#### Email identity and recovery

- Use a case-insensitive comparison for sign-in and recovery. Enforce case-insensitive uniqueness on AMS and HR/Admin account creation and edits through the database. Deliver mail to the account's stored address and keep the public recovery response generic. [Email lookup](../../../ams-server/db/queries/users.sql#L49), [recovery lookup](../../../ams-server/controllers/passwordResetController.go#L81)
- Serialize reset-link issuance and redemption and credential changes on the account, with a consistent lock order. A successful new request retires the previous link in the same transaction that creates its replacement and queues its email. The newest committed request wins regardless of which email arrives first. Enforce one unused link per account in PostgreSQL after reconciling existing duplicates. Preserve the existing expiry and single-use behavior. [Reset-link schema](../../../ams-server/db/migrations/000034_forgot_password.up.sql#L11), [request transaction](../../../ams-server/controllers/passwordResetController.go#L190)
- Change the stored email or password, revoke existing sessions and retire earlier links atomically. This covers administrator edits and resets, self-service password changes and successful link redemption. Recheck the account and link under lock at redemption. Recheck before sending a queued recovery email and skip it if the link or destination is obsolete. A delayed message already delivered must still fail at redemption. Prevent a sign-in that started before the change from storing a valid session using the earlier account state. Administrative changes must also save their audit entry in that transaction. [Redemption](../../../ams-server/controllers/passwordResetController.go#L130), [password change](../../../ams-server/controllers/userController.go#L407), [recovery worker](../../../ams-server/utils/passwordResetJobs.go#L50), [audit decision](./06-administration.md)

#### Rollout and evidence

1. The owner will remove existing accounts as needed before P4 deploys. Migration 74 applies case-insensitive uniqueness in one step and fails if any case-only duplicates remain. See the separate pending-link decision above for P6.
2. Deploy consistent checks to all identity writers and recovery workers before retiring the fallback. Handle queued messages from older versions safely by draining them or skipping obsolete ones. Keep the public request contract and configured expiry. Fallback must retain the ability to reject invalidated links and old sessions. Pause affected recovery actions if a compatible fallback is unavailable.
3. In Go and PostgreSQL, test login and recovery casing, existing collisions, concurrent requests, redemption racing an email or password change, and older sign-ins racing session revocation. Verify rollback of both session and link changes when a privileged account change cannot save its audit entry. In Newman and Playwright, test two reset requests, delayed delivery, credential changes in another tab, and sign-in with the new credentials. Extend the [password recovery browser suite](../../../tests/regression/e2e/forgot-password.spec.ts) and document dedicated coverage and rollout checks in the [testing guide](../../../tests/regression/TESTING_GUIDE.md).

#### Effect on earlier and later decisions

Account-wide revocation applies to email and password changes. Product-only changes still use current authorization and preserve access to unaffected products under the [AMS access decision](./01-access.md). The [administrator audit decision](./06-administration.md) includes link revocation as part of the same transaction where required.
