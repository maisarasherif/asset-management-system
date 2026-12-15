# Decide how project assignments survive renames and name reuse

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: none

## Question

How should asset and component assignments identify a project while name-based clients and stable project IDs coexist?

North is renamed West. A different project then takes the name North. How should an old client saving an open form be handled? Decide what blank, ambiguous, archived and unassigned values mean for staff, client visibility, file downloads and quarantine guards. What evidence allows name joins to be retired?

**Proposed phase 1 regression check**

Use two clients and distinct grants. Rename and reuse a name, try whitespace via the API, then compare directory, detail, counts and document access. Preserve legitimate warehouse assignments.

**Planning references**

- [Project rename breaks assignments and name reuse transfers them](../../../docs/audits/bug-audit.md#L159) · High (A1)
- [A whitespace project can match unassigned warehouse assets](../../../docs/audits/bug-audit.md#L194) · Medium (A2)

## Comments

### 13 December 2026 · Resolution, revised 14 December 2026

Store the permanent project ID for equipment assignments. Renaming a project changes the displayed name. Reusing a name creates no link to equipment already assigned to a different ID. The owner agreed that older forms may still save ordinary edits. Changing or clearing an assignment requires a current form that records the intended project ID or an explicit unassignment.

#### Assignment and visibility

- The parent asset's assignment continues to determine the project scope of client portal reads and certificate downloads. Keep the existing checks for active projects and client project grants alongside AMS Product Access. An independent component assignment and a template component's default continue to describe their own deployment. Neither grants client access to the parent asset. The protected SELF equipment component mirrors its parent. Existing spare parts stores already use project IDs and keep their current links. [Client query](../../../ams-server/db/queries/client_portal.sql#L99), [template spin-up](../../../ams-server/db/migrations/000049_centralize_display_id_allocator.up.sql#L313), [equipment record](../../../ams-server/db/queries/assets.sql#L211), [spare parts stores](../../../ams-server/db/migrations/000058_spare_parts_inventory.up.sql#L2)
- Keep archived assignments linked and visible to staff. Retain the active-project requirement for client access. A blank equipment assignment represents warehouse or unassigned equipment and has no client project scope. Keep unresolved nonblank legacy text visible to staff as unresolved. It confers no client access and is not relabelled as warehouse. Reject blank or whitespace-only project names consistently at the API and database boundaries. [Existing project constraints](../../../ams-server/db/migrations/000027_client_project_access.up.sql#L7), [client detail access](../../../ams-server/db/queries/client_portal.sql#L19)
- Compare project IDs when applying the quarantine deployment guard. A rename keeps the same assignment. A move to another project remains subject to the existing asset and component hold rules. Preserve the current treatment of unassignment. Test parent and SELF synchronization within the same transaction. [Deployment guard](../../../ams-server/db/migrations/000057_central_maintenance.up.sql#L70)

#### Older forms and rollout

1. Add nullable project references and an ID field to supported payloads while retaining the readable name for existing clients. Represent omitted, explicit unassignment and a selected ID distinctly. Resolve both validation and the write within the same transaction. On a project change, compare the assignment the editor loaded with the current stored assignment to prevent a stale move. Return the project name from the referenced row for display.
2. Backfill clear, uniquely matched assignments in assets, independently assigned components and template defaults. Treat the SELF component as a copy of its parent's assignment. A present-day name match cannot by itself settle a known rename, name reuse or other disputed history. Report those cases for review, retain the legacy evidence and leave their project ID unset until confirmed. A migration rerun must preserve links already established by ID. Unresolved template text must not create a project assignment during spin-up. [Original project backfill](../../../ams-server/db/migrations/000027_client_project_access.up.sql#L16), [asset register view](../../../ams-server/db/migrations/000067_diving_system_details.up.sql#L7)
3. In older requests, omission or a label that still matches the attached project's current display name may save ordinary changes while preserving the stored project ID. An exact echo of an unresolved legacy value may preserve that value and its unresolved status. Treat a differing name or a blank sent against an assigned asset as a possible assignment change. Return a refresh-required conflict. Cancel the save and tell the user to reopen the form and reselect the project before trying again. This includes an old full-form save carrying a name that has since changed. A legacy creation request may create unassigned equipment when it supplies a blank project or omits it. Assigning a project on creation requires the current form. Template configuration already resubmits stored defaults during unrelated edits, so use the same preservation rules for template defaults. [Asset form](../../../ams-frontend-cloudscape/src/features/assets/AssetFormPage.tsx#L98), [component form](../../../ams-frontend-cloudscape/src/features/assets/ComponentFormPage.tsx#L291), [template form](../../../ams-frontend-cloudscape/src/features/templates/TemplateConfigurePage.tsx#L167)
4. Move client authorization queries together, including lists, totals, details, category and test filters, certificate summaries and file access. Verify staff search continues to find assets and linked templates by the current displayed project name. During the mixed deployment, hold project renames and name reuse if any serving instance still authorizes by name. Resume those operations once all such readers enforce project IDs. Keep legacy fields for compatibility as needed. Fallback must retain ID-based authorization or temporarily close affected client reads. Restoring name-based authorization after a rename or reuse could change who can see an asset. [Staff template search](../../../ams-server/db/queries/asset_templates.sql#L58), [client file authorization](../../../ams-server/db/queries/client_portal.sql#L157), [certificate summary](../../../ams-server/db/queries/certificates.sql#L455), [component category authorization](../../../ams-server/db/queries/components.sql#L274)

#### Acceptance evidence

- **Go and PostgreSQL.** Rehearse an upgrade with clear, blank, unknown and archived assignments and a template with an unresolved default. Verify repeated backfill, stable references through rename, concurrent move checks, SELF synchronization and quarantine outcomes. Confirm that the attempted creation of a project with a blank normalized name fails.
- **Newman.** Use isolated project grants to compare client lists, counts, details, category filters, certificate summary and authenticated download outcomes through a rename and subsequent name reuse. Cover archived projects, suspended grants, label-only edits, explicit unassignment and rejected stale saves. Extend the [client portal collection](../../../tests/regression/api/client-asset-certificates.postman_collection.json).
- **Playwright.** Keep an older edit open while the project name changes. Confirm the stale save is cancelled and the reopened form selects the project by ID. Verify that client navigation and equipment counts continue to refer to the intended project. Cover ordinary edits using an unchanged assignment label. Extend the [client portal browser suite](../../../tests/regression/e2e/client-asset-certificates.spec.ts).
- Cutover requires review of backfill exceptions, authorization parity for confirmed assignments across every client surface, proof that blank and unresolved rows confer no access and a fallback rehearsal. Record the dedicated tests and runner coverage in the [testing guide](../../../tests/regression/TESTING_GUIDE.md).
