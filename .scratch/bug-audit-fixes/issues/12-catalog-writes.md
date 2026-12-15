# Set the boundaries for catalog edits and component updates

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: [Decide how project assignments survive renames and name reuse](./02-project-identity.md)

## Question

Which values are shared across catalog scopes, and which edits must succeed or fail together when a component uses a scoped category?

Consider renaming a shared dictionary entry while moving it to an occupied position, choosing a parent outside the scope, and two partial component edits to separate fields. How do staff and client projections agree on parentage? How should old category IDs be interpreted?

**Proposed phase 1 regression check**

Duplicate a scope and force a conflict on save. Inspect both scopes for partial changes. Move a category, compare the two views and race serial, location and assignment edits.

**Planning references**

- [A rejected catalog save still changes shared data](../../../docs/audits/bug-audit.md#L178) · High (A6)
- [Category moves disagree between staff and client views](../../../docs/audits/bug-audit.md#L261) · Medium (A7)
- [Concurrent component patches can lose unrelated edits](../../../docs/audits/bug-audit.md#L280) · Medium (A8)

## Comments

### 13 December 2026 · Resolution, revised 14 December 2026

The owner confirmed that a category name is shared wherever that category is used. Moving or reordering a category affects only the catalog being edited. If two operators edit the same component, the first successful save takes effect. AMS cancels the second save if it was opened against the older version and tells the operator to reopen the component and try again.

#### Catalog names and placement

- Show when a name edit affects multiple catalogs before the operator saves. Keep parent, order and membership local to each catalog. Where a membership already stores a local description, edits to that description affect that catalog alone. Shared main-category descriptions stay shared. Update shared details and catalog placement in one transaction when the request changes both. A rejected move or occupied sort position must roll back the entire edit, including any dictionary rename. Apply the same rule when creating either kind of category and its membership together. [Current main category save](../../../ams-server/controllers/catalogScopeController.go#L445), [current category save](../../../ams-server/controllers/catalogScopeController.go#L679)
- Require a category's parent to belong to the same catalog. Enforce the relationship in PostgreSQL after reporting existing inconsistencies for review. Resolve the displayed parent and category from the scoped membership in staff and client lists and detail views. A dictionary ID remains a broad read filter. For writes, an older request can preserve its existing membership or resolve a global category ID when it identifies one eligible membership. Require explicit scope selection when the ID is ambiguous and reject contradictory scoped and global IDs. [Scope tables](../../../ams-server/db/migrations/000033_catalog_scopes.up.sql#L17), [legacy resolver](../../../ams-server/controllers/catalogScopeController.go#L40), [client component projection](../../../ams-server/db/queries/client_portal.sql#L76)

#### Overlapping component edits

- Use one revision for the component. Compare it atomically with the revision captured when the form opened. Cancel a stale save even when the edits concern different fields, such as serial number and location. A partial update writes only the fields it supplies. Treat category and scoped membership as one group. Validate any project change and quarantine restriction under the existing project assignment rules. Distinguish omitted fields from explicit clears.
- Require the expected revision for both partial updates and full replacements. Maintain existing restrictions on editing protected whole-equipment component records. [Current partial edit](../../../ams-server/controllers/componentController.go#L316), [component update query](../../../ams-server/db/queries/components.sql#L236), [project assignment decision](./02-project-identity.md)

#### Rollout and regression evidence

1. Add compatible scoped read and edit metadata, then transition maintained clients to explicit scoped IDs and revision-aware updates. Keep older reads available. Reject legacy writes that would require guessing a membership or overwriting a row without a reliable baseline once the new write rules are enforced. Preserve existing assignments through the migration and surface ambiguous rows for authorized review. A fallback must preserve atomic writes and scope checks or pause the affected edits.
2. In Go and PostgreSQL, force an occupied sort position during a shared rename, verify both catalogs retain their previous values, and reject an out-of-scope parent. Test one successful local move and compare staff and client results. Race patches to different fields, patches to the same field and changes to category or project assignments. Verify the stale request changes no fields and that a fresh save still runs the relevant validation.
3. In Newman and Playwright, verify the shared-rename notice, conflict messaging, reopening before retry, staff and client category agreement and the legacy fallback path. Extend the [catalog API suite](../../../tests/regression/api/template-catalog.postman_collection.json), [catalog browser suite](../../../tests/regression/e2e/template-catalog.spec.ts) and [client portal browser suite](../../../tests/regression/e2e/client-asset-certificates.spec.ts).

#### Effect on other decisions

Use the same scoped membership rules in [template configuration](./08-template-consistency.md) while preserving existing template and certificate links. Preserve permanent project identity and the protection against stale project changes from the [project assignment decision](./02-project-identity.md). Carry the protected whole-equipment distinction into the next [equipment identity decision](./13-equipment-identity.md).
