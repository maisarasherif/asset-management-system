# Set the business date and month-end rules across products

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: none

## Question

Which calendar rules should drive suggested validity, expiry status, filtering and display across AMS and HR/Admin?

Resolve January 31 plus one month in leap and ordinary years, the last valid day, Dubai midnight on a UTC host and date-only rendering west of UTC. Distinguish an operator override from a default and a business date from an event timestamp. How will older timestamp representations round-trip?

**Proposed phase 2 regression check**

Freeze the clock on either side of Dubai midnight and test day 30, day zero and day minus one. Compare creation, renewal preview, dashboard, client summary, expiring endpoint, history and date inputs.

**Planning references**

- [The same one-month validity produces different expiry dates](../../../docs/audits/bug-audit.md#L477) · High (D1)
- [The expiring endpoint omits today's certificates and returns stale statuses](../../../docs/audits/bug-audit.md#L495) · Medium (D2)
- [Dubai midnight changes the showcase and inspections before the dashboard](../../../docs/audits/bug-audit.md#L510) · Medium (D3)
- [Calendar dates display one day early west of UTC](../../../docs/audits/bug-audit.md#L531) · Medium (D4)

## Comments

### 14 December 2026 · Current behavior

- Generated certificate renewal already limits a suggested expiry to the last day of the target month when the original day does not exist there. The AMS and HR/Admin editors can instead roll the suggested date into the following month. [Generated expiry calculation](../../../ams-server/certificateissuance/preview.go#L158), [AMS editor](../../../ams-frontend-cloudscape/src/features/assets/CertificateFormPage.tsx#L75), [HR/Admin editor](../../../ams-frontend-cloudscape/src/features/hr-admin/RecordEditorModal.tsx#L49)
- Some AMS lists use the server's current date. Showcase and inspections already use the current Dubai date. The expiring endpoint compares precise timestamps and can omit a certificate that expires today. [Asset summary](../../../ams-server/controllers/assetController.go#L735), [Showcase](../../../ams-server/controllers/equipmentShowcaseController.go#L34), [expiring certificates query](../../../ams-server/db/queries/certificates.sql#L145)
- Recorded issuance and maintenance dates include SQL date-only fields. Existing certificate and HR/Admin record dates also have timestamp representations. Keep calendar dates separate from event times and verify how each existing representation was written before changing its display or comparison. [Date formatter](../../../ams-frontend-cloudscape/src/utils/format.ts#L7), [issuance schema](../../../ams-server/db/migrations/000052_certificate_issuance.up.sql#L29)

### 14 December 2026 · Resolution

The owner confirmed that suggested expiry dates use the last valid day of the target month when the original day does not exist there. One month from January 31 lands on February 28 or February 29. A certificate remains valid through its expiry date in Dubai and becomes Expired when the next Dubai day starts. June 10 is therefore Expiring Soon throughout June 10 for a certificate expiring that day.

#### Calendar rules

- Reuse the existing month-end calculation for newly suggested dates across AMS creation and renewal and HR/Admin record forms. Keep the original day when it exists in the target month. Preserve dates already saved and explicit overrides where allowed. Treat date entry validation, including the existing issue and expiry ordering rules, separately from status on expiry day. [Generated expiry calculation](../../../ams-server/certificateissuance/preview.go#L158), [HR/Admin record validation](../../../ams-server/controllers/hrAdminController.go#L77)
- Capture the current Dubai business date once per request or scan and pass it to the related queries. For certificates with expiry dates, calculate status from calendar days. Day zero through day 30 are Expiring Soon, and dates earlier than today are Expired. Make the expiring endpoint include all of expiry day and compute the returned status from the same rules. Keep its configurable selection window and the separate HR/Admin reminder policy. A certificate without an expiry continues to follow its existing rules. [Current status calculation](../../../ams-server/controllers/certificateController.go#L24), [expiring endpoint](../../../ams-server/controllers/certificateController.go#L582), [HR/Admin reminder policy](../../../ams-server/utils/hrAdminReminderService.go#L322)
- Apply the same business date to dashboard and client summaries, lists and counts, Showcase, inspection candidates, renewal publication and applicable reminder checks and reports. Render issue, expiry and due dates as dates without browser time-zone conversion. True event times, such as when an issuance was recorded, keep their event time formatting. [Showcase query](../../../ams-server/db/queries/equipment_showcase.sql#L9), [publication status](../../../ams-server/certificateissuance/issuance.go#L341), [date input and output helpers](../../../ams-frontend-cloudscape/src/utils/format.ts#L63)

#### Rollout and regression evidence

1. Keep the existing API representations during rollout and convert dates consistently at the boundaries. Round-trip SQL dates and the existing date-input encoding without shifting them. For older timestamps, verify the field's original date convention before interpreting them, and keep the stored value when the date was left unchanged. Identify ambiguous legacy values separately. Preserve issued snapshots and recorded documents. [Existing HR/Admin round-trip](../../../ams-server/controllers/hrComplianceEditController.go#L96), [issuance history dates](../../../ams-server/db/queries/certificate_issuance.sql#L77)
2. Verify in Go and PostgreSQL with a fixed clock on both sides of Dubai midnight while the server uses UTC. Cover expiry today, yesterday, day 30 and day 31. Compare list, count, status, reminder eligibility and inspection results. Test January 31 in leap and ordinary years, February 29 plus 12 months and a date that needs no clamping. [AMS status tests](../../../ams-server/controllers/certificateController_test.go#L8), [HR/Admin Dubai boundary fixture](../../../ams-server/hr_admin_integration_test.go#L774)
3. Verify in Newman that the API includes expiry day and reports consistent status. In Playwright, compare date inputs and display in Dubai and a browser time zone west of UTC. Cover suggested dates, allowed manual overrides, and saved document dates across dashboard, client and history views. Coordinate rollout across date consumers so mixed serving versions do not leave contradictory expiry decisions. [Testing guide](../../../tests/regression/TESTING_GUIDE.md)

#### Effect on later decisions

Use the Dubai day boundary in [inspection cycle closure](./16-inspection-cycle.md) and [scan outcomes and reminder history](./21-scan-results.md). Calendar defaults govern suggestions. Required dates and the handling of in-use types remain part of [certificate and compliance type transitions](./17-type-transitions.md).
