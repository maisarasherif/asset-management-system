# Keep HR reminder email recipients current

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: none

## Question

How should HR/Admin handle multiple email addresses, edits to reminder settings and recipients removed before a queued email goes out?

Consider a reminder timing save after someone removes a recipient, and an email job that was queued using the previous list.

**Proposed phase 1 regression check**

Round-trip old and new email jobs through a test queue and inspect captured recipients. Save both settings pages in opposite orders and verify the next recipient list and reminder timing.

**Planning references**

- [Configuring multiple HR recipients prevents email delivery](../../../docs/audits/bug-audit.md#L774) · High (N1)
- [Saving reminder timing can restore removed recipients](../../../docs/audits/bug-audit.md#L812) · High (N3)

## Comments

### 13 December 2026 · Resolution, revised 14 December 2026

The owner confirmed that HR/Admin emails that have yet to be sent use the current HR/Admin recipient settings. A recipient removed before dispatch is excluded. A blank current list skips delivery. ClickUp is deferred in a separate ticket.

#### Email and settings behavior

- Parse and validate each configured address on the server. Report invalid entries at save time and pass the accepted addresses separately to the mail sender. An explicit empty list clears the destination. Preserve the existing single-address password recovery behavior and apply these recipient rules only to HR/Admin reminders. [HR email enqueue](../../../ams-server/utils/hrAdminReminderService.go#L234), [email header construction](../../../ams-server/utils/emailService.go#L76), [recovery email worker](../../../ams-server/utils/passwordResetJobs.go#L50)
- Each settings page updates only the fields it owns. The Reminder Policy page owns timing. Delivery settings own recipient fields. An omitted field preserves its saved value, and an explicit clear is distinct from omission. Compare the saved configuration revision when either page writes. If another save has advanced it, cancel the stale save and tell the operator to reopen the settings and try again. [Policy payload](../../../ams-frontend-cloudscape/src/features/hr-admin/HRAdminReminderPolicyPage.tsx#L98), [delivery payload](../../../ams-frontend-cloudscape/src/features/hr-admin/HRAdminNotificationConfigPage.tsx#L75), [current upsert](../../../ams-server/db/queries/product_access.sql#L101)
- Resolve the current HR/Admin list immediately before dispatching each pending email. Existing jobs may still contain old addresses. Use the recorded reminder source to identify HR/Admin and look up its current list. If the source cannot be established, stop dispatch and record the reason. Record an intentional skip when the HR list is cleared and a configuration error when it is invalid. [Current worker](../../../ams-server/utils/notificationJobs.go#L74)

#### Rollout and regression evidence

1. Add edits scoped to each settings page and move maintained clients over before retiring unversioned full replacements. During cutover, reject older writes that could restore stale settings. Upgrade workers before relying on recipient removal to affect queued email. Drain or pause any workers that still send to saved destinations. Fallback must retain dispatch-time checks or pause affected email delivery.
2. In Go and PostgreSQL, interleave timing and recipient changes in both orders. Reject the second stale save, then reopen and confirm that a fresh save preserves the first change. Exercise two edits to the same setting, explicit clears and invalid addresses. Queue reminders before removing a recipient, changing the whole list or clearing it. Inspect recipients with a fake mail transport for old and new payloads, using no external mail service. Confirm that unrelated mail paths still use their existing destinations.
3. In Newman and Playwright, use two settings tabs to verify that a second stale save is cancelled and prompts the operator to reopen the form. Save again from the latest configuration and verify that the timing change and recipient change both persist. Extend the [HR/Admin Go tests](../../../ams-server/hr_admin_integration_test.go), [API suite](../../../tests/regression/api/hr-admin-product.postman_collection.json) and [browser suite](../../../tests/regression/e2e/hr-admin-product.spec.ts).

#### Effect on other decisions

The [email and password recovery decision](./07-account-recovery.md) governs password reset mail. HR/Admin ClickUp destinations are covered by the [deferred ClickUp decision](./28-hr-clickup-destinations.md).
