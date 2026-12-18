# Decide how in-use certificate and compliance types may change

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: [Define conflict handling for HR renewals and corrections](./09-hr-concurrency.md), [Set the business date and month-end rules across products](./15-calendar.md), [Choose how publication closes an inspection cycle](./16-inspection-cycle.md)

## Question

When should an in-use type be editable, require a new definition or require a coordinated transition?

Compare an issued one-time AMS test becoming renewable, an expiring test becoming one-time with an open inspection, a pending template test, an HR person type changing to vehicle and an HR type gaining an expiry obligation. Which references, dates and existing documents must be preserved or required before accepting the change?

**Proposed phase 2 regression check**

Exercise both record edits and catalog edits. Compare certificate summary, open inspections, training matrix, active compliance versions, renewal queue and reminder eligibility before and after accepted and rejected transitions.

**Planning references**

- [A renewable certificate can remain valid indefinitely after a type change](../../../docs/audits/bug-audit.md#L387) · High (C2)
- [Changing a used record type can remove training data from the matrix](../../../docs/audits/bug-audit.md#L754) · High (H1)
- [Changing a one-time type to renewable can leave records outside every reminder scan](../../../docs/audits/bug-audit.md#L789) · High (H5)

## Comments

### 14 December 2026 · Resolution

The owner confirmed that changing the rules of an in-use type requires a new type. Existing records keep their original rules. This applies to switching between one-time and renewable, and to changing whether an HR/Admin type belongs to a person, vehicle or company. Names and descriptions can still be edited.

- Reject these rule changes on referenced types through the API as well as the catalog form. Show a clear message directing staff to create a new type. Check references and apply the change atomically so a concurrent assignment cannot attach a record to rules that are changing. Named references from records and templates stay linked to their original type. A template can explicitly select the new type for future assets. [Template decision](./08-template-consistency.md)
- Keep existing certificates and compliance records on the type they were issued or created with. Use the normal creation workflow for a replacement under a different type, with its own evidence and required dates. Preserve the original history through the applicable AMS or HR/Admin lifecycle. A pending template certificate may remain pending before it has issuance dates. It must have valid dates for its renewal rules before publication. A rename or description edit must not close an inspection or change reminder eligibility. [Certificate write decision](./03-certificate-write.md), [inspection history decision](./04-inspection-history.md), [inspection cycle decision](./16-inspection-cycle.md)
- Preserve IDs, dates and documents during rollout. Report incompatible existing records for review. Apply the guard on all serving write paths. Fallback must keep the guard or pause the affected type edits. Existing records and compatible reads remain available.

Verify in Go, Newman and Playwright that an in-use one-time type cannot become renewable in place, an HR person type cannot become a vehicle type, and an issued certificate cannot be retyped through a direct API edit. Exercise a race between assignment and a type change. Create a replacement under the new type and confirm the required dates, training matrix, reminders and inspection behavior. Verify that rejected changes leave the original history and active work intact. [Testing guide](../../../tests/regression/TESTING_GUIDE.md)
