# Specify truthful scan outcomes and reminder history

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: [Set the business date and month-end rules across products](./15-calendar.md)

## Question

How should a run distinguish scanned candidates, skipped items, queued deliveries, provider outcomes and unfinished work?

Consider a deadline halfway through a batch, a later renewal changing the displayed date, and the difference between an explicit day zero and an empty reminder list element. What must the event capture at claim time? Which older results can be reported reliably?

**Proposed phase 2 regression check**

Compare the scheduler response and UI to the queue and delivery records after a partial run. Renew the source and re-open the old event. Check explicit zero, trailing commas and doubled separators in both policy editors.

**Planning references**

- [A partial scan can be reported as completed](../../../docs/audits/bug-audit.md#L860) · Medium (N7)
- [Historical delivery rows display the latest expiry](../../../docs/audits/bug-audit.md#L877) · Medium (N8)
- [A trailing comma creates an unintended expiry-day reminder](../../../docs/audits/bug-audit.md#L893) · Low (N9)

## Comments

### 14 December 2026 · Resolution

- **Scan results.** Report an interrupted run as incomplete. Count matched reminders and committed queue entries so staff can see what finished, for example **“Scan incomplete. 6 of 10 reminders queued.”** Use the outcomes already available to account for skips and failures. Queue counts describe work accepted for sending. Apply the same result in the AMS and HR/Admin scheduler pages.
- **Reminder history.** Save the expiry date on each new delivery history record when the reminder is evaluated, including failures recorded before queueing. Show that date after renewal. Show **“Original expiry date unavailable”** for older records that lack a reliable original date. Use the existing delivery history and add the date in a compatible migration so older records can still be read.
- **Reminder days.** Trim and ignore empty comma-separated entries in both HR/Admin policy editors. Treat `0` as an expiry-day reminder only when it was entered explicitly. Continue to validate nonempty values and preserve the supported behavior for an entirely empty policy.

Verify a scan interrupted after some queue commits, and compare the status and counts shown in each scheduler with the database. Renew a certificate or HR/Admin record and confirm that its earlier successful and failed reminders show the original expiry, with the missing-date label for legacy rows. In both policy editors, cover trailing and doubled commas, whitespace and explicit zero, and compare the saved settings with the resulting reminder schedule. Roll out the additive history-date field before writers and readers use it. Verify old and new delivery records together before relying on the revised history display.
