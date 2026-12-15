# Asset Management System bug audit

**12 December 2026 · Final source check at `d5dbb9a2234ce47bdc4d00afd9a1859dfebf84ce`**

**56 findings** across React, Go, SQL and PostgreSQL. 28 high, 24 medium, 4 low. The review began at `3f2590b` with four local Equipment Showcase and regression files already modified. Those files were committed separately during the review. The final check covered the resulting revision, including the showcase selection logic in A5. The audit itself changed only this report.

## What to address first

1. **Protect current evidence and completed work.** C1 can replace a new certificate with old evidence after publication. W3 and W4 can leave the wrong inspection open or remove its history. H2 can supersede the newest HR document with an older draft. Start with write preconditions and retention rules.
2. **Keep edits attached to the intended record.** A1 links client assets by mutable names. I1 can apply a count to a different store after browser navigation. T1 and W1 let old editors undo newer work. Test each with two independent operators.
3. **Make account changes durable.** P1–P3 cover inconsistent effective roles and startup overwrites. P5 covers recovery links that outlive account changes.
4. **Verify the actual recipient and outcome of reminders.** N1–N4 can suppress reminders or select unintended recipients. Check outstanding failed deliveries before replaying any jobs.
5. **Check existing records before applying repairs.** Compare current certificate files with the latest completed issuance and any subsequent legitimate legacy uploads. Check for unmatched project names, open inspections on renewed certificates, inconsistent HR type references and renewable records without dates. Keep ambiguous cases for review. No production incidence is inferred here.

## Coverage and severity

| Workflow | High | Medium | Low | Total |
|---|---:|---:|---:|---:|
| [Accounts, sessions and platform administration](#accounts-sessions-and-platform-administration) | 4 | 3 | 0 | 7 |
| [Projects, client portal, assets and catalog](#projects-client-portal-assets-and-catalog) | 2 | 6 | 0 | 8 |
| [Templates, asset creation and competency rules](#templates-asset-creation-and-competency-rules) | 3 | 1 | 0 | 4 |
| [Certificates, issuance, recovery and evidence](#certificates-issuance-recovery-and-evidence) | 5 | 2 | 1 | 8 |
| [Dates, summaries and reports](#dates-summaries-and-reports) | 1 | 4 | 0 | 5 |
| [Maintenance, shared work orders and quarantine](#maintenance-shared-work-orders-and-quarantine) | 4 | 1 | 1 | 6 |
| [Spare parts and stock history](#spare-parts-and-stock-history) | 1 | 1 | 1 | 3 |
| [HR/Admin, training matrix and document lifecycle](#hradmin-training-matrix-and-document-lifecycle) | 3 | 3 | 0 | 6 |
| [Scheduling, email, ClickUp and delivery history](#scheduling-email-clickup-and-delivery-history) | 5 | 3 | 1 | 9 |
| **Total** | 28 | 24 | 4 | **56** |

**High** means a realistic path to lost or misattributed records, incorrect access or recipients, missed obligations or materially wrong operational decisions. **Medium** means a bounded inconsistency, a recoverable failed workflow or an issue requiring specific timing or configuration. **Low** means a misleading control or correctable input problem. IDs group workflows and do not indicate rank.

**Review method**

Three parallel reviewers examined certificates and templates, HR/Admin, and maintenance and inventory. The consolidation pass covered shared platform behavior, projects, assets, client access, catalog, dashboard, reporting, schedulers and interactions between those areas. Review included the ten feature directories, routes, forms, client queries, Go handlers, services, workers, storage lifecycle, database queries, migrations through 000064, and related tests. The route inventory includes 225 registrations in protectedRoutes.go and three in unprotectedRoutes.go, including optional job UI routes. All 382 named queries in 30 SQL files had corresponding names in generated Go. Selected generated statements were checked against source. Matching names alone does not establish SQL equivalence.

**Evidence and limits**

Findings follow code paths in this checkout. The scenarios below are reproduction instructions for isolated fixtures. Races describe specific possible orderings of statements. No live database, browser, remote storage, email or ClickUp operation was performed. No integration, Playwright or Newman suites were run. Small in-memory checks executed the existing TypeScript helpers for D1, D4 and N9. Dependency checks used the locally installed gomail and River sources. Deployment configuration, live row counts and incident frequency remain unverified. Paths are relative to the repository root with one-based line numbers. Each link opens the first indicated source line.

**Upgrade retention note, excluded from the defect count**

On installations upgrading from the legacy maintenance schema, migration 000059 carries forward plan thresholds and holds but deletes old routine-maintenance deliveries and matching queued jobs, drops the event table and removes completion columns. The upgrade fixture explicitly expects this removal. If those records are needed, archive and verify them before cutover. A fresh installation has no prior history to lose. See [ams-server/db/migrations/000059_retire_asset_maintenance.up.sql:2-32](../../ams-server/db/migrations/000059_retire_asset_maintenance.up.sql#L2) and [tests/regression/fixtures/maintenance-upgrade-verify.sql:3-26](../../tests/regression/fixtures/maintenance-upgrade-verify.sql#L3).

## Accounts, sessions and platform administration

### P1 · High · Role changes leave existing sessions on the previous role

**Reproduction and impact**

An administrator edits an active user's role, for example from staff to client. Refresh the account in the user's already-open session. The update changes the user row but leaves the stored token intact. Middleware refreshes status and token only. Session details and role gates keep using the old claims, so the change does not take effect consistently until another login or expiry. Suspension itself is checked.

**Recommended fix**

Invalidate the session in the same write on a role or identity change, or derive the current role from the validated user row. Test promotion and demotion in a second session.

**Evidence**
- [`ams-frontend-cloudscape/src/features/admin/AdministrationPage.tsx:485-503`](../../ams-frontend-cloudscape/src/features/admin/AdministrationPage.tsx#L485)
- [`ams-server/controllers/userController.go:375-401,706-732,831-855`](../../ams-server/controllers/userController.go#L375)
- [`ams-server/db/queries/users.sql:83-88`](../../ams-server/db/queries/users.sql#L83)
- [`ams-server/middleware/authMiddleware.go:45-52,81-104,126-163`](../../ams-server/middleware/authMiddleware.go#L45)
- [`ams-server/db/generated/users.sql.go:472-490`](../../ams-server/db/generated/users.sql.go#L472)

### P2 · High · A restart undoes account changes to the seeded administrator

**Reproduction and impact**

Change the seeded account's password or suspend it, then restart with the original seed settings. Startup finds the existing email and writes ACTIVE, SUPER_ADMIN and a new hash of the configured password. These writes occur on every start, outside the normal administration and audit flow.

**Recommended fix**

Bootstrap only when the identity is missing. Make any intentional recovery or forced rotation explicit, transactional and audited. Verify two consecutive starts preserve an edited account.

**Evidence**
- [`ams-server/main.go:59`](../../ams-server/main.go#L59)
- [`ams-server/controllers/userController.go:879-928`](../../ams-server/controllers/userController.go#L879)
- [`ams-server/db/queries/users.sql:85-98`](../../ams-server/db/queries/users.sql#L85)

### P3 · High · The product access API accepts AMS changes that have no effect

**Reproduction and impact**

Save a suspended AMS assignment for a non-super-admin staff user through platform administration. The access listing reports the new status, but the product switcher still receives ACTIVE and staff routes still use the global role. The HR/Admin branch does consult product access. This is an API contract defect even on installations retaining global AMS roles.

**Recommended fix**

Choose a single authority. Apply AMS assignments consistently to product discovery and route checks with a migration for existing users, or reject unsupported AMS assignments and expose the global policy as read-only.

**Evidence**
- [`ams-server/dto/dto.go:137-141`](../../ams-server/dto/dto.go#L137)
- [`ams-server/controllers/platformController.go:39-77,113-159`](../../ams-server/controllers/platformController.go#L39)
- [`ams-server/db/queries/product_access.sql:31-78`](../../ams-server/db/queries/product_access.sql#L31)
- [`ams-server/routes/protectedRoutes.go:21-25,150-163`](../../ams-server/routes/protectedRoutes.go#L21)
- [`ams-server/middleware/authMiddleware.go:126-155`](../../ams-server/middleware/authMiddleware.go#L126)

### P5 · High · Outstanding recovery emails survive identity and password changes

**Reproduction and impact**

Request a reset, then have an administrator correct the account email or reset the password before the link expires. The old link remains current in the database. Reset looks up the user by ID, with no requirement that the account still has the identity or password for which the link was issued. A later reset can undo the correction. Admin password replacement and session clearing are also separate commits, and the handler still returns success if clearing the session fails.

**Recommended fix**

Serialize changes on the user row. Commit password, session invalidation and consumption of pending resets together. Bind reset issuance to an account revision and check it at redemption.

**Evidence**
- [`ams-server/controllers/passwordResetController.go:130-139,161-181,197-226`](../../ams-server/controllers/passwordResetController.go#L130)
- [`ams-server/controllers/userController.go:375-401,456-473,538-565`](../../ams-server/controllers/userController.go#L375)
- [`ams-server/db/queries/users.sql:85-88,95-105`](../../ams-server/db/queries/users.sql#L85)
- [`ams-server/db/migrations/000034_forgot_password.up.sql:11-25`](../../ams-server/db/migrations/000034_forgot_password.up.sql#L11)

### P4 · Medium · Login and password recovery disagree on email identity

**Reproduction and impact**

Register two accounts differing only in the letter case of the email. The admin form preserves case and the database's text uniqueness and login comparison distinguish the two. A recovery lookup folds case and takes one row without an ordering rule. Reset requests for both email spellings can resolve to the same account, leaving the other account without a reliable recovery path.

**Recommended fix**

Resolve existing case collisions explicitly before adding uniqueness on the agreed normalized value. Use that same value for registration, updates, login, seeding and recovery.

**Evidence**
- [`ams-frontend-cloudscape/src/features/admin/AdministrationPage.tsx:486-501`](../../ams-frontend-cloudscape/src/features/admin/AdministrationPage.tsx#L486)
- [`ams-server/controllers/userController.go:273-293,752`](../../ams-server/controllers/userController.go#L273)
- [`ams-server/db/migrations/000001_init_schema.up.sql:6`](../../ams-server/db/migrations/000001_init_schema.up.sql#L6)
- [`ams-server/db/queries/users.sql:25-33,60-62`](../../ams-server/db/queries/users.sql#L25)
- [`ams-server/controllers/passwordResetController.go:234-242,295-297`](../../ams-server/controllers/passwordResetController.go#L234)

### P6 · Medium · Concurrent password recovery requests can both remain current

**Reproduction and impact**

Two requests for the same account reach token creation before either inserts a row, with no unused predecessor. Both invalidations affect zero rows. Both then insert different hashes and queue mail. A later request normally retires its predecessor, but here either link can be redeemed first. The hash index allows multiple pending tokens for one account.

**Recommended fix**

Lock the user before retiring previous links and issuing a replacement. Add a unique partial index on user_id where used_at is null after reconciling duplicates. Exercise two overlapping requests.

**Evidence**
- [`ams-server/controllers/passwordResetController.go:190-231`](../../ams-server/controllers/passwordResetController.go#L190)
- [`ams-server/db/migrations/000034_forgot_password.up.sql:11-25`](../../ams-server/db/migrations/000034_forgot_password.up.sql#L11)

### P7 · Medium · Successful account changes can have no management audit record

**Reproduction and impact**

Consider a role change or user deletion where writing the audit row fails after the business statement commits, for example when the request deadline expires in between. The helper logs the failure and returns no error. The account remains changed and the audit screen has no matching event.

**Recommended fix**

Write the event in the mutation transaction or add a durable transactional outbox. Check that a forced audit failure cannot leave an unrecorded change.

**Evidence**
- [`ams-server/controllers/userController.go:73-95,375-403,606-629`](../../ams-server/controllers/userController.go#L73)
- [`ams-server/db/queries/users.sql:85-88,100-120`](../../ams-server/db/queries/users.sql#L85)
- [`ams-frontend-cloudscape/src/features/admin/AdministrationPage.tsx:780-798`](../../ams-frontend-cloudscape/src/features/admin/AdministrationPage.tsx#L780)

## Projects, client portal, assets and catalog

### A1 · High · Project rename breaks assignments and name reuse transfers them

**Reproduction and impact**

Assign an asset to North and grant a client North. Rename North to West in Client Access. The project UUID and the grant survive, but the asset still says North. The client loses the asset, and even an unrelated asset edit can fail validation. Creating another North gives its clients the old asset through the name join. No asset reassignment was recorded.

**Recommended fix**

Backfill stable project foreign keys for assignments, reconcile missing matches, join on IDs and use names only for display. Test rename followed by reuse of the old name, including certificate listing and file access.

**Evidence**
- [`ams-frontend-cloudscape/src/features/admin/ClientAccessPage.tsx:120-138,286-295`](../../ams-frontend-cloudscape/src/features/admin/ClientAccessPage.tsx#L120)
- [`ams-frontend-cloudscape/src/features/assets/AssetFormPage.tsx:404-408`](../../ams-frontend-cloudscape/src/features/assets/AssetFormPage.tsx#L404)
- [`ams-server/controllers/projectController.go:61-96`](../../ams-server/controllers/projectController.go#L61)
- [`ams-server/controllers/assetController.go:619-634`](../../ams-server/controllers/assetController.go#L619)
- [`ams-server/db/queries/projects.sql:59-65`](../../ams-server/db/queries/projects.sql#L59)
- [`ams-server/db/queries/client_portal.sql:19-28,48-55,142-153,159-170`](../../ams-server/db/queries/client_portal.sql#L19)
- [`ams-server/db/migrations/000027_client_project_access.up.sql:7-17,29-37`](../../ams-server/db/migrations/000027_client_project_access.up.sql#L7)

### A6 · High · A rejected catalog save still changes shared data

**Reproduction and impact**

Duplicate a scope. In the copy rename a main category and give it a sort position already taken there. The dictionary update commits first. The scope update then violates the scoped order constraint and returns 409. Reloading shows the rename even in the original scope. Category edits have the same split and failed creates can leave unused dictionary entries.

**Recommended fix**

Wrap dictionary and membership writes in a single transaction and roll back on conflicts or a missing membership. Make the scope of a successful shared rename explicit in the editor.

**Evidence**
- [`ams-frontend-cloudscape/src/features/catalog/CatalogPage.tsx:266-305`](../../ams-frontend-cloudscape/src/features/catalog/CatalogPage.tsx#L266)
- [`ams-server/controllers/catalogScopeController.go:403-432,462-497,627-665,702-746`](../../ams-server/controllers/catalogScopeController.go#L403)
- [`ams-server/db/queries/catalog_scopes.sql:119-124,177-182,270-288,433-455`](../../ams-server/db/queries/catalog_scopes.sql#L119)
- [`ams-server/db/migrations/000033_catalog_scopes.up.sql:17-40`](../../ams-server/db/migrations/000033_catalog_scopes.up.sql#L17)

### A2 · Medium · A whitespace project can match unassigned warehouse assets

**Reproduction and impact**

The project API accepts a name consisting of two spaces, even though the React editor blocks it. With that project active and assigned, SQL trims both sides of the assignment join. An empty warehouse assignment matches that project. This case requires an API/import client. It is independent of renaming a real project.

**Recommended fix**

Reject blank normalized names at the API and with a database CHECK. Exclude blank assignments from all client joins until A1 is migrated to nullable foreign keys.

**Evidence**
- [`ams-frontend-cloudscape/src/features/admin/ClientAccessPage.tsx:470-473`](../../ams-frontend-cloudscape/src/features/admin/ClientAccessPage.tsx#L470)
- [`ams-server/dto/dto.go:201-205`](../../ams-server/dto/dto.go#L201)
- [`ams-server/controllers/projectController.go:39-51,73-86`](../../ams-server/controllers/projectController.go#L39)
- [`ams-server/controllers/assetController.go:619-623`](../../ams-server/controllers/assetController.go#L619)
- [`ams-server/db/migrations/000027_client_project_access.up.sql:7-17`](../../ams-server/db/migrations/000027_client_project_access.up.sql#L7)
- [`ams-server/db/queries/client_portal.sql:19-28,48-56,105-116`](../../ams-server/db/queries/client_portal.sql#L19)

### A3 · Medium · Editing standalone equipment leaves its certificate identity behind

**Reproduction and impact**

Create single equipment named Pump 1 with a test, then rename and relocate it. Creation copies asset metadata into the SELF component. Both edit paths change only the asset, and direct SELF edits are blocked. Certificate detail and dashboard queries can show Pump 2 as the asset beside Pump 1 as its component. The copied location and project also remain stale.

**Recommended fix**

Derive live SELF attributes from the asset, or synchronize them transactionally on every edit and backfill old rows. Preserve immutable issued snapshots separately.

**Evidence**
- [`ams-frontend-cloudscape/src/features/assets/AssetFormPage.tsx:131-145,155-159`](../../ams-frontend-cloudscape/src/features/assets/AssetFormPage.tsx#L131)
- [`ams-frontend-cloudscape/src/features/assets/CertificateDetailPage.tsx:461-468`](../../ams-frontend-cloudscape/src/features/assets/CertificateDetailPage.tsx#L461)
- [`ams-server/controllers/assetController.go:304-311,416-428,563-573`](../../ams-server/controllers/assetController.go#L304)
- [`ams-server/controllers/componentController.go:226-230,343-347`](../../ams-server/controllers/componentController.go#L226)
- [`ams-server/db/queries/assets.sql:168-179`](../../ams-server/db/queries/assets.sql#L168)
- [`ams-server/db/queries/certificates.sql:413-417`](../../ams-server/db/queries/certificates.sql#L413)

### A4 · Medium · Deleting an equipment type silently clears componentized classifications

**Reproduction and impact**

Assign a type solely to componentized assets and delete it from Catalog. The controller checks single equipment only. PostgreSQL sets every other referencing asset's type to NULL. Those assets disappear from the type's showcase and filter. Creating another type with the same name cannot recover the former links.

**Recommended fix**

Count both relationships, return an affected-asset count and require reassignment before deletion. Use RESTRICT to close the check/delete race, or provide a separate explicit bulk unassign operation.

**Evidence**
- [`ams-frontend-cloudscape/src/features/catalog/CatalogPage.tsx:2010-2016`](../../ams-frontend-cloudscape/src/features/catalog/CatalogPage.tsx#L2010)
- [`ams-server/controllers/equipmentTypeController.go:254-288`](../../ams-server/controllers/equipmentTypeController.go#L254)
- [`ams-server/db/queries/equipment_types.sql:75-81`](../../ams-server/db/queries/equipment_types.sql#L75)
- [`ams-server/db/migrations/000062_asset_equipment_type.up.sql:1-11`](../../ams-server/db/migrations/000062_asset_equipment_type.up.sql#L1)
- [`ams-server/db/migrations/000063_diving_systems_showcase_scope.up.sql:13-20`](../../ams-server/db/migrations/000063_diving_systems_showcase_scope.up.sql#L13)

### A5 · Medium · Showcase detail links fail on a fresh load beyond item 18

**Reproduction and impact**

Load more equipment, select item 19 and reload the resulting URL in a fresh tab. Selection is resolved only against loaded pages. Page one cannot contain that ID, so the type overview opens and Equipment details is disabled until the user manually loads enough pages.

**Recommended fix**

Resolve the requested asset independently, verify its type and showcase membership, and render an explicit missing or moved state. Test a cold load of a page-two link.

**Evidence**
- [`ams-frontend-cloudscape/src/features/assets/EquipmentShowcasePage.tsx:14-34,47-51,61-66,91-105`](../../ams-frontend-cloudscape/src/features/assets/EquipmentShowcasePage.tsx#L14)
- [`ams-server/db/queries/assets.sql:21-32`](../../ams-server/db/queries/assets.sql#L21)

### A7 · Medium · Category moves disagree between staff and client views

**Reproduction and impact**

Move a scoped category from parent X to Y and inspect a component using it. Catalog and staff ordering use the membership's parent. The client projection follows the original dictionary parent and still shows X. The write also accepts any existing global parent even if that parent has no membership in this scope.

**Recommended fix**

Use the scoped parent wherever a membership exists, including the client projections. Enforce a composite foreign key from the category membership to the scope's main-category membership after repairing invalid links.

**Evidence**
- [`ams-frontend-cloudscape/src/features/catalog/CatalogPage.tsx:1724,1748-1759`](../../ams-frontend-cloudscape/src/features/catalog/CatalogPage.tsx#L1724)
- [`ams-frontend-cloudscape/src/features/client/ClientAssetViewPage.tsx:48-54,180-187`](../../ams-frontend-cloudscape/src/features/client/ClientAssetViewPage.tsx#L48)
- [`ams-server/controllers/catalogScopeController.go:639-660,716-740`](../../ams-server/controllers/catalogScopeController.go#L639)
- [`ams-server/db/queries/catalog_scopes.sql:177-182,290-308,407-414`](../../ams-server/db/queries/catalog_scopes.sql#L177)
- [`ams-server/db/queries/components.sql:56-67`](../../ams-server/db/queries/components.sql#L56)
- [`ams-server/db/queries/client_portal.sql:101-104,259-260,276-279`](../../ams-server/db/queries/client_portal.sql#L101)
- [`ams-server/db/migrations/000033_catalog_scopes.up.sql:25-40`](../../ams-server/db/migrations/000033_catalog_scopes.up.sql#L25)

### A8 · Medium · Concurrent component patches can lose unrelated edits

**Reproduction and impact**

Two clients read the same component through overlapping PATCH handlers. One changes the serial number and the other updates the location. Each handler fills omitted fields from its initial read and writes a complete row. The second statement can restore the previous serial number even though that request never supplied one.

**Recommended fix**

Patch only present fields under a single SQL statement or lock before reading and merging. Add a revision check for full edits and test simultaneous changes to distinct fields.

**Evidence**
- [`ams-server/controllers/componentController.go:316-369,371-386,425-445`](../../ams-server/controllers/componentController.go#L316)
- [`ams-server/db/queries/components.sql:236-253`](../../ams-server/db/queries/components.sql#L236)

## Templates, asset creation and competency rules

### T1 · High · Saving an older template silently deletes a colleague's additions

**Reproduction and impact**

Open a template containing component A in two sessions. Add B and save in the first. Change only A in the second and save. The editor sends its entire configuration without a base revision. Go lists the now-current children and deletes every ID omitted from the submitted set, including B and its assignments.

**Recommended fix**

Version the configuration as a unit. Require the base version and advance it on all component, test and rule edits. Reject a stale save with 409 and show a reload or merge option.

**Evidence**
- [`ams-frontend-cloudscape/src/features/templates/TemplateConfigurePage.tsx:189-209,429-463`](../../ams-frontend-cloudscape/src/features/templates/TemplateConfigurePage.tsx#L189)
- [`ams-server/dto/dto.go:553-555`](../../ams-server/dto/dto.go#L553)
- [`ams-server/controllers/templateController.go:247-250,295-309,441-454`](../../ams-server/controllers/templateController.go#L247)

### T2 · High · Unchanged template tests lose identity and invalidate pending renewals

**Reproduction and impact**

Create an asset from a template with a test. Leave an approved renewal awaiting retry, then change only a template component description. Saving deletes and reinserts its test assignments. The old assignment's foreign key on the live certificate becomes NULL. That update increments renewal_version, so retry of the otherwise unchanged certificate fails the stale-version check. The new assignment ID does not restore the link.

**Recommended fix**

Diff assignments by component and test, retain stable IDs for unchanged rows and update their restrictions in place. Test both the live link and retry after an unrelated template edit.

**Evidence**
- [`ams-server/controllers/templateController.go:365-371,416-425`](../../ams-server/controllers/templateController.go#L365)
- [`ams-server/db/queries/template_component_tests.sql:48-50`](../../ams-server/db/queries/template_component_tests.sql#L48)
- [`ams-server/db/migrations/000049_centralize_display_id_allocator.up.sql:337-364`](../../ams-server/db/migrations/000049_centralize_display_id_allocator.up.sql#L337)
- [`ams-server/db/migrations/000014_add_uuid_shadow_foreign_keys.up.sql:336-337`](../../ams-server/db/migrations/000014_add_uuid_shadow_foreign_keys.up.sql#L336)
- [`ams-server/db/migrations/000017_swap_public_ids_to_uuid.up.sql:106`](../../ams-server/db/migrations/000017_swap_public_ids_to_uuid.up.sql#L106)
- [`ams-server/db/migrations/000052_certificate_issuance.up.sql:1-9`](../../ams-server/db/migrations/000052_certificate_issuance.up.sql#L1)
- [`ams-server/certificateissuance/issuance.go:251-255`](../../ams-server/certificateissuance/issuance.go#L251)

### T3 · High · Loading during a template save can silently drop signer restrictions

**Reproduction and impact**

Load a restricted template. Between reads of test assignments and their category rules, let another configuration save replace the assignment IDs. The independent reads can see the old tests and no rules for those old IDs. A subsequent save persists an empty allowed set. Future assets then permit any active category for that test.

**Recommended fix**

Fetch the whole configuration with one query or a read-only repeatable-read transaction. Return the corresponding revision for T1. In a concurrent read/save test assert that only a complete old or complete new rule set can appear.

**Evidence**
- [`ams-server/controllers/templateController.go:700-747`](../../ams-server/controllers/templateController.go#L700)
- [`ams-server/db/queries/competency.sql:148-160`](../../ams-server/db/queries/competency.sql#L148)
- [`ams-server/db/migrations/000038_test_type_competency_categories.up.sql:1-8`](../../ams-server/db/migrations/000038_test_type_competency_categories.up.sql#L1)
- [`ams-frontend-cloudscape/src/features/templates/TemplateConfigurePage.tsx:151-154,189-209,440-442`](../../ams-frontend-cloudscape/src/features/templates/TemplateConfigurePage.tsx#L151)
- [`ams-server/db/migrations/000049_centralize_display_id_allocator.up.sql:387-401`](../../ams-server/db/migrations/000049_centralize_display_id_allocator.up.sql#L387)
- [`ams-server/certificateissuance/external.go:115-125`](../../ams-server/certificateissuance/external.go#L115)

### T4 · Medium · Inactive competency assignments can block unrelated template edits

**Reproduction and impact**

Deactivate a competency assigned to component A. Edit B and save. Configuration still contains A's ID, but the active-only picker hides it. The full submission includes it and backend validation rejects the save. With obsolete assignments on multiple components, saving one correction at a time can also fail.

**Recommended fix**

Show inactive selections with their status and allow removal or replacement across the full template. Distinguish preserving a previously assigned rule from choosing a new inactive one. Avoid silently clearing restrictions.

**Evidence**
- [`ams-frontend-cloudscape/src/features/templates/TemplateConfigurePage.tsx:151-154,189-209,262-265,1098-1112`](../../ams-frontend-cloudscape/src/features/templates/TemplateConfigurePage.tsx#L151)
- [`ams-server/controllers/competencyController.go:124-130`](../../ams-server/controllers/competencyController.go#L124)
- [`ams-server/controllers/templateController.go:208,290-293`](../../ams-server/controllers/templateController.go#L208)
- [`ams-server/controllers/competencyRules.go:30-41`](../../ams-server/controllers/competencyRules.go#L30)
- [`ams-server/db/queries/competency.sql:148-160`](../../ams-server/db/queries/competency.sql#L148)

## Certificates, issuance, recovery and evidence

### C1 · High · An ordinary metadata edit can roll back a published renewal

**Reproduction and impact**

Start a notes-only edit. Let PATCH read the previous certificate, pause it, commit an external or generated renewal, then resume the edit. Go writes back the previously read file, dates and status alongside the notes. The issuance remains completed and an inspection may already have closed, but the live certificate points to previous evidence. PUT also copies an earlier file. A trigger increments the version without testing it in these updates.

**Recommended fix**

Use a conditional update against the expected renewal_version for every writer. Update only supplied metadata and return 409 on conflict. Test a renewal committed between the read and write and compare live evidence with history.

**Evidence**
- [`ams-frontend-cloudscape/src/features/assets/CertificateFormPage.tsx:90-109,240-243`](../../ams-frontend-cloudscape/src/features/assets/CertificateFormPage.tsx#L90)
- [`ams-server/controllers/certificateController.go:450-453,492-505,615-630,699-712`](../../ams-server/controllers/certificateController.go#L450)
- [`ams-server/db/queries/certificates.sql:117-132`](../../ams-server/db/queries/certificates.sql#L117)
- [`ams-server/certificateissuance/issuance.go:354-373`](../../ams-server/certificateissuance/issuance.go#L354)
- [`ams-server/db/queries/certificate_issuance.sql:51-60`](../../ams-server/db/queries/certificate_issuance.sql#L51)
- [`ams-server/db/migrations/000052_certificate_issuance.up.sql:1-9`](../../ams-server/db/migrations/000052_certificate_issuance.up.sql#L1)
- [`ams-server/db/generated/certificates.sql.go:1396-1409`](../../ams-server/db/generated/certificates.sql.go#L1396)
- [`ams-server/db/generated/certificate_issuance.sql.go:903-907`](../../ams-server/db/generated/certificate_issuance.sql.go#L903)

### C2 · High · A renewable certificate can remain valid indefinitely after a type change

**Reproduction and impact**

Edit an issued, valid one-time certificate and select a renewable test. The form sends the test change without expiry. PATCH checks date ordering only if both dates exist and retains VALID. The row counts as valid and cannot match date-based reminders. In reverse, changing an expiring certificate to one-time clears expiry and can leave an open inspection with no due date. Changing the shared test's renewal flag directly also leaves existing certificate dates untouched.

**Recommended fix**

Require a deliberate transition with new evidence and compatible dates for issued records. Keep pending tests distinct. Block in-use catalog mode changes until affected records and open inspections can be reconciled together.

**Evidence**
- [`ams-frontend-cloudscape/src/features/assets/CertificateFormPage.tsx:90-109,624-635,676-696`](../../ams-frontend-cloudscape/src/features/assets/CertificateFormPage.tsx#L90)
- [`ams-frontend-cloudscape/src/features/catalog/CatalogPage.tsx:327-332`](../../ams-frontend-cloudscape/src/features/catalog/CatalogPage.tsx#L327)
- [`ams-server/controllers/certificateController.go:101-127,685-712`](../../ams-server/controllers/certificateController.go#L101)
- [`ams-server/controllers/testTypeController.go:92-111`](../../ams-server/controllers/testTypeController.go#L92)
- [`ams-server/db/queries/test_types.sql:42-44`](../../ams-server/db/queries/test_types.sql#L42)
- [`ams-server/db/queries/certificates.sql:162-179,473-487`](../../ams-server/db/queries/certificates.sql#L162)
- [`ams-server/db/migrations/000060_shared_work_orders.up.sql:19-38,52-58`](../../ams-server/db/migrations/000060_shared_work_orders.up.sql#L19)

### C3 · High · Deleting the source strands failed approvals and their files

**Reproduction and impact**

Let an issuance store its file and fail before publication. Delete the certificate, directly or through an otherwise deletable asset. The issuance survives with a null live reference. Listing and retry need the source, abandonment locks the missing certificate and cleanup requires abandonment. The operator loses the normal path to reconcile the approval and remove the unpublished object. Completed documents may still be addressable by known IDs.

**Recommended fix**

Block deletion while unresolved approvals exist, including through parent cascades. Preserve an archive reference and a recovery path independent of a live certificate. Verify remote cleanup before clearing any outstanding obligation.

**Evidence**
- [`CONTEXT.md:193-194`](../../CONTEXT.md#L193)
- [`ams-frontend-cloudscape/src/features/assets/AssetsDirectoryPage.tsx:225-250`](../../ams-frontend-cloudscape/src/features/assets/AssetsDirectoryPage.tsx#L225)
- [`ams-server/controllers/certificateController.go:528-549`](../../ams-server/controllers/certificateController.go#L528)
- [`ams-server/db/queries/certificates.sql:138-139`](../../ams-server/db/queries/certificates.sql#L138)
- [`ams-server/db/migrations/000014_add_uuid_shadow_foreign_keys.up.sql:292,333`](../../ams-server/db/migrations/000014_add_uuid_shadow_foreign_keys.up.sql#L292)
- [`ams-server/db/migrations/000052_certificate_issuance.up.sql:17-22`](../../ams-server/db/migrations/000052_certificate_issuance.up.sql#L17)
- [`ams-server/controllers/certificateIssuanceController.go:81-88,249-256`](../../ams-server/controllers/certificateIssuanceController.go#L81)
- [`ams-server/certificateissuance/issuance.go:251-255`](../../ams-server/certificateissuance/issuance.go#L251)
- [`ams-server/certificateissuance/recovery.go:86-89,112-120`](../../ams-server/certificateissuance/recovery.go#L86)

### C4 · High · Switching renewal sources hides the file that will be submitted

**Reproduction and impact**

Choose a file, signer and dates under External. Switch to Generate and back. The native input remounts empty, but the parent retains selectedFile. The button checks parent state, so a user can change the dates and submit a file the control now says is absent. The server publishes the supplied bytes.

**Recommended fix**

Clear the external draft and approval identity on source changes, or display a controlled, persistent filename and require explicit confirmation. Test switching both directions before submission.

**Evidence**
- [`ams-frontend-cloudscape/src/features/assets/CertificateDetailPage.tsx:84-92,137-145,189-190,317,496-525,573-583`](../../ams-frontend-cloudscape/src/features/assets/CertificateDetailPage.tsx#L84)
- [`ams-server/controllers/certificateIssuanceController.go:199-208`](../../ams-server/controllers/certificateIssuanceController.go#L199)
- [`ams-server/certificateissuance/issuance.go:354-373`](../../ams-server/certificateissuance/issuance.go#L354)

### C5 · High · Unreadable evidence can complete an inspection

**Reproduction and impact**

Use a truncated PDF saved with the correct extension and multipart type, valid renewal dates and an eligible signer. The external path checks size, declared type and byte identity. Matching the stored hash only proves the same bytes were returned. A nonempty corrupt document can become current and close the inspection. The legacy upload has a similar header-based check.

**Recommended fix**

Validate actual supported formats before accepting evidence, including a bounded decode or structural read and rejection of empty or truncated documents. Test that invalid evidence leaves both the current certificate and the inspection unchanged.

**Evidence**
- [`ams-frontend-cloudscape/src/features/assets/CertificateDetailPage.tsx:507-525`](../../ams-frontend-cloudscape/src/features/assets/CertificateDetailPage.tsx#L507)
- [`ams-server/controllers/certificateIssuanceController.go:199-208`](../../ams-server/controllers/certificateIssuanceController.go#L199)
- [`ams-server/certificateissuance/external.go:46-55`](../../ams-server/certificateissuance/external.go#L46)
- [`ams-server/certificateissuance/issuance.go:260-268,302-316,354-373`](../../ams-server/certificateissuance/issuance.go#L260)
- [`ams-server/controllers/certificateController.go:770-785`](../../ams-server/controllers/certificateController.go#L770)
- [`ams-server/db/migrations/000060_shared_work_orders.up.sql:66-81`](../../ams-server/db/migrations/000060_shared_work_orders.up.sql#L66)

### C6 · Medium · A temporary source-read failure disables normal retry

**Reproduction and impact**

After the processing claim, let the preview-source read time out but restore database connectivity for failure bookkeeping. Any read error follows the same branch as a verified version change. The separate recovery context persists STALE_CERTIFICATE. The history UI then withholds retry even though the source may be unchanged.

**Recommended fix**

Classify transient read errors separately, reserving stale for a confirmed mismatch or missing source. Verify recovery controls after a read timeout and after an actual version conflict.

**Evidence**
- [`ams-server/certificateissuance/issuance.go:217-225,251-255`](../../ams-server/certificateissuance/issuance.go#L217)
- [`ams-server/controllers/certificateRecoveryController.go:154-158`](../../ams-server/controllers/certificateRecoveryController.go#L154)
- [`ams-frontend-cloudscape/src/features/assets/CertificateIssuanceHistory.tsx:96-102`](../../ams-frontend-cloudscape/src/features/assets/CertificateIssuanceHistory.tsx#L96)

### C7 · Medium · Upload audit details change when a competent person's profile changes

**Reproduction and impact**

Complete an external renewal, then edit the person's name or category in Administration. The uploads endpoint resolves the current profile and category for the old audit entry. It can now disagree with the immutable signer in issuance history. A legacy entry can likewise appear to document details that were never captured at upload time.

**Recommended fix**

Read the issuance snapshot for linked uploads. For legacy entries show only recorded evidence or clearly identify current directory details. Test a rename and category reassignment after issuance.

**Evidence**
- [`CONTEXT.md:201-206`](../../CONTEXT.md#L201)
- [`ams-frontend-cloudscape/src/features/admin/AdministrationPage.tsx:550-561`](../../ams-frontend-cloudscape/src/features/admin/AdministrationPage.tsx#L550)
- [`ams-server/controllers/competencyController.go:283-293`](../../ams-server/controllers/competencyController.go#L283)
- [`ams-server/db/queries/competency.sql:265-273`](../../ams-server/db/queries/competency.sql#L265)
- [`ams-server/controllers/certificateController.go:911-915`](../../ams-server/controllers/certificateController.go#L911)
- [`ams-server/db/queries/certificates.sql:247-265`](../../ams-server/db/queries/certificates.sql#L247)
- [`ams-server/db/queries/certificate_issuance.sql:77-87`](../../ams-server/db/queries/certificate_issuance.sql#L77)

### C8 · Low · Certificate creation accepts an empty issuing authority until submission

**Reproduction and impact**

Fill in the other required fields and leave the authority empty or one character long. The form's validation allows submission. The Go DTO requires 2–200 characters and the handler rejects it, leaving the operator to diagnose the failed save.

**Recommended fix**

Mirror the trimmed length rule in the form, show an inline field error and test boundary lengths at both layers.

**Evidence**
- [`ams-frontend-cloudscape/src/features/assets/CertificateFormPage.tsx:375-385,439-469,700-704`](../../ams-frontend-cloudscape/src/features/assets/CertificateFormPage.tsx#L375)
- [`ams-server/dto/dto.go:414-420`](../../ams-server/dto/dto.go#L414)
- [`ams-server/controllers/certificateController.go:297-300`](../../ams-server/controllers/certificateController.go#L297)

## Dates, summaries and reports

### D1 · High · The same one-month validity produces different expiry dates

**Reproduction and impact**

Create an AMS certificate or accept the default for a renewable HR record issued 31 January 2027. The form advances the JavaScript month without clamping, suggesting 3 March. The generated renewal path clamps to 28 February. With a 2028 issue date the two AMS helpers returned 2 March and 29 February. The forms send their computed value and the servers accept the later day, shifting compliance and reminder dates.

**Recommended fix**

Share a month-end-clamping calendar helper for all suggestions. Preserve deliberate overrides where allowed. Test January 29–31, leap years and 12 months from leap day.

**Evidence**
- [`ams-frontend-cloudscape/src/features/assets/CertificateFormPage.tsx:74-83,375-381,685-694`](../../ams-frontend-cloudscape/src/features/assets/CertificateFormPage.tsx#L74)
- [`ams-frontend-cloudscape/src/features/assets/GeneratedCertificatePreview.tsx:9-16`](../../ams-frontend-cloudscape/src/features/assets/GeneratedCertificatePreview.tsx#L9)
- [`ams-server/certificateissuance/preview.go:158-163`](../../ams-server/certificateissuance/preview.go#L158)
- [`ams-server/controllers/certificateController.go:352-366`](../../ams-server/controllers/certificateController.go#L352)
- [`ams-frontend-cloudscape/src/features/hr-admin/RecordEditorModal.tsx:49-65,90-98,325-338`](../../ams-frontend-cloudscape/src/features/hr-admin/RecordEditorModal.tsx#L49)
- [`ams-server/controllers/hrAdminController.go:77-87,702-710`](../../ams-server/controllers/hrAdminController.go#L77)

### D2 · Medium · The expiring endpoint omits today's certificates and returns stale statuses

**Reproduction and impact**

Use a certificate saved as VALID when more than 30 days remained. With ten days remaining, compare the expiring API with detail. The former returns the stored status unchanged. On its expiry day, a midnight timestamp fails the lower bound after midnight, while detail treats the whole date as expiring soon. This concerns the expiring API. The scheduler uses a different query.

**Recommended fix**

Use an inclusive business-date range and compute response status from the same as-of date as detail. Assert the returned status and membership on day 30, day zero and the following day.

**Evidence**
- [`ams-server/controllers/certificateController.go:23-53,568-589`](../../ams-server/controllers/certificateController.go#L23)
- [`ams-server/controllers/certificateController_test.go:22-29`](../../ams-server/controllers/certificateController_test.go#L22)
- [`ams-server/db/queries/certificates.sql:141-179`](../../ams-server/db/queries/certificates.sql#L141)

### D3 · Medium · Dubai midnight changes the showcase and inspections before the dashboard

**Reproduction and impact**

On a server configured to UTC, inspect an asset at 01:00 Dubai with an expiry exactly 30 Dubai calendar days away. Showcase and inspection SQL include it, while dashboard and client list parameters still use yesterday and see 31 days. The disagreement lasts until UTC midnight. The same boundary affects expired totals.

**Recommended fix**

Pass one explicit Dubai business date to list, summary, detail and publication calculations. Keep date-only values separate from instants. Test a fixed clock at 20:00 UTC with two host time zones.

**Evidence**
- [`ams-frontend-cloudscape/src/features/dashboard/DashboardPage.tsx:151-169`](../../ams-frontend-cloudscape/src/features/dashboard/DashboardPage.tsx#L151)
- [`ams-server/controllers/assetController.go:667-669`](../../ams-server/controllers/assetController.go#L667)
- [`ams-server/controllers/certificateController.go:1026-1038`](../../ams-server/controllers/certificateController.go#L1026)
- [`ams-server/controllers/clientController.go:220-232`](../../ams-server/controllers/clientController.go#L220)
- [`ams-server/controllers/equipmentShowcaseController.go:36`](../../ams-server/controllers/equipmentShowcaseController.go#L36)
- [`ams-server/db/queries/certificates.sql:422-424,473-477`](../../ams-server/db/queries/certificates.sql#L422)
- [`ams-server/db/queries/equipment_showcase.sql:24-30`](../../ams-server/db/queries/equipment_showcase.sql#L24)
- [`ams-server/db/migrations/000060_shared_work_orders.up.sql:22-28`](../../ams-server/db/migrations/000060_shared_work_orders.up.sql#L22)
- [`ams-server/certificateissuance/issuance.go:344-352`](../../ams-server/certificateissuance/issuance.go#L344)

### D4 · Medium · Calendar dates display one day early west of UTC

**Reproduction and impact**

View 2027-01-31T00:00:00Z in a browser using America/Los_Angeles. The shared formatter returns Jan 30, 2027, while the UTC date field and issuance document refer to Jan 31. The offset applies to date-only business values rendered as local instants.

**Recommended fix**

Use a date-only representation or explicitly format these UTC-midnight fields in UTC. Keep local formatting for timestamps such as upload time. Test detail, history and the edit form together.

**Evidence**
- [`ams-frontend-cloudscape/src/utils/format.ts:7-11,21-24,63-71`](../../ams-frontend-cloudscape/src/utils/format.ts#L7)
- [`ams-frontend-cloudscape/src/features/assets/CertificateDetailPage.tsx:444-449,499`](../../ams-frontend-cloudscape/src/features/assets/CertificateDetailPage.tsx#L444)
- [`ams-frontend-cloudscape/src/features/assets/CertificateIssuanceHistory.tsx:76`](../../ams-frontend-cloudscape/src/features/assets/CertificateIssuanceHistory.tsx#L76)
- [`ams-server/certificateissuance/pdf.go:242-249`](../../ams-server/certificateissuance/pdf.go#L242)
- [`ams-frontend-cloudscape/src/features/maintenance/RoutinePlansPage.tsx:31`](../../ams-frontend-cloudscape/src/features/maintenance/RoutinePlansPage.tsx#L31)

### D5 · Medium · Tracker PDF replaces non-ASCII names and symbols with question marks

**Reproduction and impact**

Download a dashboard tracker containing a component named Mât 2 or an Arabic name. The report writer substitutes ? for every rune above 126, losing identifying information. This affects the register and sheet writer. Generated examination documents have a separate renderer.

**Recommended fix**

Embed a suitable Unicode font, support the required script shaping and verify output by extracting text and visually checking representative names and units.

**Evidence**
- [`ams-frontend-cloudscape/src/features/dashboard/DashboardPage.tsx:174-179`](../../ams-frontend-cloudscape/src/features/dashboard/DashboardPage.tsx#L174)
- [`ams-frontend-cloudscape/src/lib/api/ams.ts:576-581`](../../ams-frontend-cloudscape/src/lib/api/ams.ts#L576)
- [`ams-server/controllers/certificateController.go:1179-1193`](../../ams-server/controllers/certificateController.go#L1179)
- [`ams-server/utils/report_pdf.go:602-631`](../../ams-server/utils/report_pdf.go#L602)

## Maintenance, shared work orders and quarantine

### W1 · High · A stale plan form can reopen maintenance immediately after completion

**Reproduction and impact**

Open a 100-hour interval plan with its next service at 100 hours. Complete the order elsewhere at 125 hours. Completion advances the plan to 225. In the first form change only the title and save. The full update restores 100 and immediately evaluates the plan. With no open order left, a second order, notifications and possibly a new hold follow.

**Recommended fix**

Increment a revision on edits and automatic advances. Require it on PUT, reject stale forms and display the current due thresholds. Test completion between form load and save.

**Evidence**
- [`ams-frontend-cloudscape/src/features/maintenance/RoutinePlansPage.tsx:48-61`](../../ams-frontend-cloudscape/src/features/maintenance/RoutinePlansPage.tsx#L48)
- [`ams-server/maintenance/work_orders.go:129-140`](../../ams-server/maintenance/work_orders.go#L129)
- [`ams-server/maintenance/plans.go:71-104,109-122,133-147`](../../ams-server/maintenance/plans.go#L71)
- [`ams-server/db/queries/maintenance.sql:17-23,49-54`](../../ams-server/db/queries/maintenance.sql#L17)

### W2 · High · A second manual red tag silently loses the new reason

**Reproduction and impact**

Tag the same target twice with different reasons and no linked work orders. The second call returns 201 but reuses the existing hold without storing the new reason or actor. The release dialog shows only the first reason. An administrator can release without knowing the second reported fault.

**Recommended fix**

Keep one open hold and append attributed reason events, showing them during release. Alternatively return an explicit conflict for duplicate manual tags. Preserve automatic addition of linked work orders.

**Evidence**
- [`ams-frontend-cloudscape/src/features/maintenance/QuarantineZonePage.tsx:46-57,61-68`](../../ams-frontend-cloudscape/src/features/maintenance/QuarantineZonePage.tsx#L46)
- [`ams-server/controllers/maintenanceController.go:317-327`](../../ams-server/controllers/maintenanceController.go#L317)
- [`ams-server/maintenance/quarantine.go:14-46`](../../ams-server/maintenance/quarantine.go#L14)
- [`ams-server/db/queries/maintenance_quarantine.sql:2-12`](../../ams-server/db/queries/maintenance_quarantine.sql#L2)
- [`ams-server/db/migrations/000057_central_maintenance.up.sql:57-67`](../../ams-server/db/migrations/000057_central_maintenance.up.sql#L57)

### W3 · High · An inspection opened during publication can survive the renewal

**Reproduction and impact**

Take a certificate newly within 30 days with no order yet. Begin publication A and pause before its certificate UPDATE. Scanner B starts later, locks the certificate, creates the due inspection and commits. A publishes a year-long renewal. PostgreSQL NOW() for A is still A's transaction start, earlier than B's created_at. Publication skips the normal due-date refresh and the completion trigger excludes the newer order. It stays open with the old due date, prevents another open cycle and cannot be manually closed.

**Recommended fix**

Identify the prior cycle under the certificate lock and close that cycle explicitly before checking whether the new one is already due. Avoid ordering transactions by their start timestamps. Test both schedules with two database sessions.

**Evidence**
- [`ams-server/certificateissuance/issuance.go:318-338,354-373`](../../ams-server/certificateissuance/issuance.go#L318)
- [`ams-server/maintenance/plans.go:154-157`](../../ams-server/maintenance/plans.go#L154)
- [`ams-server/db/queries/certificate_issuance.sql:51-60`](../../ams-server/db/queries/certificate_issuance.sql#L51)
- [`ams-server/db/migrations/000060_shared_work_orders.up.sql:10-16,19-38,45-56,66-81`](../../ams-server/db/migrations/000060_shared_work_orders.up.sql#L10)
- [`ams-server/controllers/maintenanceController.go:213-216`](../../ams-server/controllers/maintenanceController.go#L213)

### W4 · High · Completed inspection history can move to another asset or disappear

**Reproduction and impact**

Issue a certificate on component A. Change the certificate's component to B through the API. The shared view resolves even completed jobs through the current component, so the earlier job follows B while its issuance still describes A. Deleting that certificate cascades the inspection rows. The retained issuance alone cannot restore the job's identity, start state and original work-order link.

**Recommended fix**

Snapshot the equipment and title on each cycle, preserve the completed link to issuance and restrict destructive reparenting or deletion while history exists. Test both certificate and parent deletion.

**Evidence**
- [`CONTEXT.md:163-167`](../../CONTEXT.md#L163)
- [`ams-server/dto/dto.go:427-433`](../../ams-server/dto/dto.go#L427)
- [`ams-server/controllers/certificateController.go:632-639,670-712`](../../ams-server/controllers/certificateController.go#L632)
- [`ams-server/db/queries/certificates.sql:117-139`](../../ams-server/db/queries/certificates.sql#L117)
- [`ams-server/db/migrations/000060_shared_work_orders.up.sql:4-13,93-100`](../../ams-server/db/migrations/000060_shared_work_orders.up.sql#L4)
- [`ams-server/db/migrations/000052_certificate_issuance.up.sql:17-22,56-70`](../../ams-server/db/migrations/000052_certificate_issuance.up.sql#L17)

### W5 · Medium · A successful scan spanning midnight can skip an entire day

**Reproduction and impact**

Start the scanner just before Dubai midnight with a due asset temporarily locked. Both candidate queries run before midnight. Release the lock just after midnight, within the timeout. New candidates that became due at midnight were absent from the lists. The successful loop now calculates its next wake from the new date and sleeps until the following midnight unless another scan is triggered.

**Recommended fix**

Compare the Dubai date at scan start and finish. Immediately run a catch-up pass if it changed. Test a controlled clock crossing midnight while processing the last asset.

**Evidence**
- [`ams-server/main.go:38-40`](../../ams-server/main.go#L38)
- [`ams-server/maintenance/plans.go:154-169,177-189`](../../ams-server/maintenance/plans.go#L154)
- [`ams-server/db/queries/maintenance.sql:43-46`](../../ams-server/db/queries/maintenance.sql#L43)
- [`ams-server/db/migrations/000060_shared_work_orders.up.sql:19-28`](../../ams-server/db/migrations/000060_shared_work_orders.up.sql#L19)

### W6 · Low · Maintenance picker shows an internal SELF component as a separate target

**Reproduction and impact**

Open the component selector for standalone equipment when adding a plan or hold. The request sends kind, but the handler reads component_kind. The internal SELF bridge appears alongside whole equipment. Choosing it is normalized to the whole asset during save.

**Recommended fix**

Use component_kind consistently and suppress the component selector for single equipment. Test the picker options and the saved target.

**Evidence**
- [`ams-frontend-cloudscape/src/features/maintenance/shared.tsx:92-104`](../../ams-frontend-cloudscape/src/features/maintenance/shared.tsx#L92)
- [`ams-frontend-cloudscape/src/lib/api/ams.ts:615-619`](../../ams-frontend-cloudscape/src/lib/api/ams.ts#L615)
- [`ams-frontend-cloudscape/src/lib/api/list-query.ts:3-8`](../../ams-frontend-cloudscape/src/lib/api/list-query.ts#L3)
- [`ams-server/controllers/componentController.go:100-114`](../../ams-server/controllers/componentController.go#L100)
- [`ams-server/db/queries/components.sql:61-64`](../../ams-server/db/queries/components.sql#L61)
- [`ams-server/maintenance/work_orders.go:60-62`](../../ams-server/maintenance/work_orders.go#L60)

## Spare parts and stock history

### I1 · High · Browser Back can submit a count to the previous store

**Reproduction and impact**

Use the same part in stores A and B with equal per-store versions but different quantities. Visit A, choose B, open Set count and use browser Back to A while the dialog is open. The component retains B's part and draft, but takes the store from the current URL. Saving sends B's count to A. The server locks A and accepts its matching version.

**Recommended fix**

Capture the store ID and name with the selected balance, show both in the dialog and close or block the form on navigation. Test history navigation with equal versions in both stores.

**Evidence**
- [`ams-frontend-cloudscape/src/app/router.tsx:173`](../../ams-frontend-cloudscape/src/app/router.tsx#L173)
- [`ams-frontend-cloudscape/src/components/shared/useListControls.ts:13-21,37-46`](../../ams-frontend-cloudscape/src/components/shared/useListControls.ts#L13)
- [`ams-frontend-cloudscape/src/features/maintenance/SparePartsPage.tsx:35-40,50-64,86-93`](../../ams-frontend-cloudscape/src/features/maintenance/SparePartsPage.tsx#L35)
- [`ams-server/maintenance/inventory.go:20-33`](../../ams-server/maintenance/inventory.go#L20)
- [`ams-server/db/queries/spare_parts.sql:28-32`](../../ams-server/db/queries/spare_parts.sql#L28)

### I2 · Medium · Stock history can show the wrong final change

**Reproduction and impact**

Usage A starts and waits on its order lock. B counts the part from 10 to 12 and commits. A then locks stock, consumes one and commits 11. The log uses NOW() from transaction start, so A sorts before B chronologically. The newest history entry reports 12 while the correct live balance is 11.

**Recommended fix**

Persist the resulting stock version with each change under the existing row lock and order by that per-store, per-part sequence. Use actual event time for display.

**Evidence**
- [`ams-server/maintenance/inventory.go:37-44,51-74,81-92`](../../ams-server/maintenance/inventory.go#L37)
- [`ams-server/db/migrations/000058_spare_parts_inventory.up.sql:39-50`](../../ams-server/db/migrations/000058_spare_parts_inventory.up.sql#L39)
- [`ams-server/db/queries/spare_parts.sql:31-32,44-55`](../../ams-server/db/queries/spare_parts.sql#L31)
- [`ams-frontend-cloudscape/src/features/maintenance/SparePartsPage.tsx:97-108`](../../ams-frontend-cloudscape/src/features/maintenance/SparePartsPage.tsx#L97)

### I3 · Low · An unknown store looks like a valid store with zero stock

**Reproduction and impact**

Open the inventory route with a valid but absent store UUID in store_id and no in-stock filter. The URL wins over the known-store list. A left join beginning at parts returns the entire catalog with zero quantities and versions for that nonexistent store. A count cannot be persisted there.

**Recommended fix**

Validate existence before listing stock and distinguish a missing store from an empty one. Return 404 and let the UI select a valid store before enabling counts.

**Evidence**
- [`ams-frontend-cloudscape/src/features/maintenance/SparePartsPage.tsx:35-38,48-59`](../../ams-frontend-cloudscape/src/features/maintenance/SparePartsPage.tsx#L35)
- [`ams-server/controllers/inventoryController.go:53-69`](../../ams-server/controllers/inventoryController.go#L53)
- [`ams-server/db/queries/spare_parts.sql:13-26`](../../ams-server/db/queries/spare_parts.sql#L13)

## HR/Admin, training matrix and document lifecycle

### H1 · High · Changing a used record type can remove training data from the matrix

**Reproduction and impact**

Create a PERSON training type, add a record and then change the type to VEHICLE. The creation path verifies subject compatibility, but type update changes the shared definition alone. The foreign key checks only its ID. The person's record remains stored while the matrix options and row join now exclude it.

**Recommended fix**

Reject subject-type changes for referenced definitions and offer a new type instead. Enforce the subject/type pair with a composite foreign key. Identify incompatible existing records before enabling it.

**Evidence**
- [`ams-frontend-cloudscape/src/features/hr-admin/HRAdminRecordTypesPage.tsx:170-181,354-356`](../../ams-frontend-cloudscape/src/features/hr-admin/HRAdminRecordTypesPage.tsx#L170)
- [`ams-server/controllers/hrAdminController.go:516-526,668-671`](../../ams-server/controllers/hrAdminController.go#L516)
- [`ams-server/db/queries/hr_admin.sql:390-402`](../../ams-server/db/queries/hr_admin.sql#L390)
- [`ams-server/db/migrations/000039_hr_admin_platform_foundation.up.sql:110-115`](../../ams-server/db/migrations/000039_hr_admin_platform_foundation.up.sql#L110)
- [`ams-server/db/queries/hr_training_matrix.sql:7-11,19-28`](../../ams-server/db/queries/hr_training_matrix.sql#L7)

### H2 · High · Renewing from a stale directory can supersede newer evidence

**Reproduction and impact**

Open Renew for the same active record in two subject directories. A submits a new document and later expiry. B then submits the original draft with its old file and earlier expiry. The server locks the record but never compares the version B opened. It marks A's version historical and makes B's stale content current. The separate edit flow already checks freshness.

**Recommended fix**

Require the base version ID and revision on renewal. Compare them after locking, reject stale submissions and show the current version before retrying. Check that the renewal queue retains A's dates.

**Evidence**
- [`ams-frontend-cloudscape/src/features/hr-admin/SubjectDirectory.tsx:155-163`](../../ams-frontend-cloudscape/src/features/hr-admin/SubjectDirectory.tsx#L155)
- [`ams-frontend-cloudscape/src/features/hr-admin/hrAdminRegistry.ts:50-66`](../../ams-frontend-cloudscape/src/features/hr-admin/hrAdminRegistry.ts#L50)
- [`ams-frontend-cloudscape/src/features/hr-admin/RecordEditorModal.tsx:165-177`](../../ams-frontend-cloudscape/src/features/hr-admin/RecordEditorModal.tsx#L165)
- [`ams-server/controllers/hrAdminController.go:755-796`](../../ams-server/controllers/hrAdminController.go#L755)
- [`ams-server/controllers/hrComplianceEditController.go:86-94,152-159`](../../ams-server/controllers/hrComplianceEditController.go#L86)
- [`ams-server/db/queries/hr_admin.sql:583-607`](../../ams-server/db/queries/hr_admin.sql#L583)

### H5 · High · Changing a one-time type to renewable can leave records outside every reminder scan

**Reproduction and impact**

Save a one-time record without expiry, then edit the type to renewable. The type update does not backfill or validate existing current versions. These records now violate the renewable creation rule and fail the scanner's non-null expiry predicate. A default validity on the type alone does not populate the stored date.

**Recommended fix**

Before enabling renewable mode, require explicit valid expiries for affected current versions or handle them in a visible exception queue. Validate policy changes and affected records in the same transaction.

**Evidence**
- [`CONTEXT.md:131-136`](../../CONTEXT.md#L131)
- [`ams-frontend-cloudscape/src/features/hr-admin/HRAdminRecordTypesPage.tsx:114-127,351-361`](../../ams-frontend-cloudscape/src/features/hr-admin/HRAdminRecordTypesPage.tsx#L114)
- [`ams-server/controllers/hrAdminController.go:70-87,516-526`](../../ams-server/controllers/hrAdminController.go#L70)
- [`ams-server/db/queries/hr_admin.sql:390-402,709-725`](../../ams-server/db/queries/hr_admin.sql#L390)
- [`ams-server/db/migrations/000055_hr_admin_renewal_status.up.sql:39-45`](../../ams-server/db/migrations/000055_hr_admin_renewal_status.up.sql#L39)

### H3 · Medium · Two document-number corrections can overwrite each other

**Reproduction and impact**

Open the number editor twice on the same current version. Save a correction in A and then save B's older draft. Both checks pass because the version ID and current flag have not changed. The second value replaces the first in place without a new version.

**Recommended fix**

Return the revision alongside the number and require it in the conditional update. Report a conflict for a changed number on the same version as well as for a newly issued version.

**Evidence**
- [`ams-frontend-cloudscape/src/features/hr-admin/DocumentNumberModal.tsx:13-23,72-76`](../../ams-frontend-cloudscape/src/features/hr-admin/DocumentNumberModal.tsx#L13)
- [`ams-server/controllers/hrTrainingMatrixController.go:66-68,87-109`](../../ams-server/controllers/hrTrainingMatrixController.go#L66)
- [`ams-server/db/queries/hr_admin.sql:652-658`](../../ams-server/db/queries/hr_admin.sql#L652)

### H4 · Medium · An open subject editor can change archived records

**Reproduction and impact**

Open a person, company or vehicle for editing. Archive it in another session and submit the first form. The UI hides edit for archived rows, but all three SQL updates match the ID alone. They can still change the archived identity used by historical records. The same writes allow stale edits to overwrite concurrent updates.

**Recommended fix**

Require ACTIVE and the expected revision in each update. Distinguish a conflict from a missing subject and refresh the editor on conflict.

**Evidence**
- [`ams-frontend-cloudscape/src/features/hr-admin/HRAdminPersonsPage.tsx:253-254,308-335`](../../ams-frontend-cloudscape/src/features/hr-admin/HRAdminPersonsPage.tsx#L253)
- [`ams-frontend-cloudscape/src/features/hr-admin/HRAdminVehiclesPage.tsx:250,303-329`](../../ams-frontend-cloudscape/src/features/hr-admin/HRAdminVehiclesPage.tsx#L250)
- [`ams-frontend-cloudscape/src/features/hr-admin/HRAdminCompaniesPage.tsx:254,307-333`](../../ams-frontend-cloudscape/src/features/hr-admin/HRAdminCompaniesPage.tsx#L254)
- [`ams-server/controllers/hrAdminController.go:207,305,403`](../../ams-server/controllers/hrAdminController.go#L207)
- [`ams-server/db/queries/hr_admin.sql:97-105,189-197,281-289`](../../ams-server/db/queries/hr_admin.sql#L97)

### H6 · Medium · Failed attachment workflows leave private objects without a cleanup path

**Reproduction and impact**

In HR, upload a document and then let record creation fail on a duplicate active subject/type. Cancel. The upload exists but no version references it. The deletion worker starts from version keys, so this object never enters that path. A registration failure can also leave only the bytes. In AMS legacy upload, deleting the certificate while the remote PUT is in flight leaves the successful upload without a matching database update or audit row.

**Recommended fix**

Persist a staged key before the remote write. Finalize it with attachment metadata, and periodically reconcile aged, unreferenced uploads after locking and rechecking references. Treat uncertain commits separately from confirmed rollbacks. Include both HR and legacy AMS in the reconciliation test.

**Evidence**
- [`ams-frontend-cloudscape/src/features/hr-admin/RecordEditorModal.tsx:151-177`](../../ams-frontend-cloudscape/src/features/hr-admin/RecordEditorModal.tsx#L151)
- [`ams-server/controllers/hrAdminController.go:688-696,851-862`](../../ams-server/controllers/hrAdminController.go#L688)
- [`ams-server/controllers/hrAdminLifecycle.go:229-270`](../../ams-server/controllers/hrAdminLifecycle.go#L229)
- [`ams-server/db/queries/hr_admin_lifecycle.sql:40-55`](../../ams-server/db/queries/hr_admin_lifecycle.sql#L40)
- [`ams-frontend-cloudscape/src/features/assets/CertificateFormPage.tsx:252-271`](../../ams-frontend-cloudscape/src/features/assets/CertificateFormPage.tsx#L252)
- [`ams-server/controllers/certificateController.go:836-884`](../../ams-server/controllers/certificateController.go#L836)
- [`ams-server/utils/storage.go:114-138,158-169`](../../ams-server/utils/storage.go#L114)
- [`ams-server/db/queries/certificates.sql:133-136`](../../ams-server/db/queries/certificates.sql#L133)

## Scheduling, email, ClickUp and delivery history

### N1 · High · Configuring multiple HR recipients prevents email delivery

**Reproduction and impact**

Save two comma-separated addresses as the settings page directs. Run a reminder with working SMTP settings. The query and job preserve the CSV as one string and SetHeader receives a single To value. The pinned gomail implementation parses each value as one mailbox, so it rejects the list before sending to either recipient. Retrying the same payload repeats the failure. The dependency calls mail.ParseAddress for each header value in gopkg.in/gomail.v2@81ebce5c23df/send.go, lines 76–91 and 110–114.

**Recommended fix**

Parse and validate all recipients on the server when saving. Pass each mailbox as a separate header argument or use separate deliveries. Test a two-address message against a captured SMTP envelope.

**Evidence**
- [`ams-frontend-cloudscape/src/features/hr-admin/HRAdminNotificationConfigPage.tsx:58-65,75-82,166-170`](../../ams-frontend-cloudscape/src/features/hr-admin/HRAdminNotificationConfigPage.tsx#L58)
- [`ams-server/controllers/hrAdminController.go:1014-1021`](../../ams-server/controllers/hrAdminController.go#L1014)
- [`ams-server/db/queries/product_access.sql:118-125`](../../ams-server/db/queries/product_access.sql#L118)
- [`ams-server/db/queries/hr_admin.sql:705`](../../ams-server/db/queries/hr_admin.sql#L705)
- [`ams-server/utils/hrAdminReminderService.go:246-258`](../../ams-server/utils/hrAdminReminderService.go#L246)
- [`ams-server/utils/notificationJobs.go:74-77`](../../ams-server/utils/notificationJobs.go#L74)
- [`ams-server/utils/emailService.go:76-83`](../../ams-server/utils/emailService.go#L76)
- [`ams-server/go.mod:16`](../../ams-server/go.mod#L16)

### N2 · High · Blank HR assignees can route HR reminders to the global ClickUp assignee

**Reproduction and impact**

Configure a global ClickUp assignee and an HR list with no valid HR assignee. The UI says an assignee is required but validates email only. An empty parsed slice is omitted in the queued JSON. The worker receives nil, applies the global default and passes it with the HR task. Where that user is eligible in the list, HR work goes to an unintended recipient. The pinned River client serializes the arguments as JSON before insertion (github.com/riverqueue/river v0.38.0, client.go line 1672).

**Recommended fix**

Make defaulting source-specific. Validate HR list and assignee configuration together and preserve explicit empty values across job serialization. Test the actual queue encode/decode round trip with a global default set.

**Evidence**
- [`CONTEXT.md:76`](../../CONTEXT.md#L76)
- [`ams-frontend-cloudscape/src/features/hr-admin/HRAdminNotificationConfigPage.tsx:108-116,194-202,226`](../../ams-frontend-cloudscape/src/features/hr-admin/HRAdminNotificationConfigPage.tsx#L108)
- [`ams-server/utils/hrAdminReminderService.go:184-189,292-299,347-360`](../../ams-server/utils/hrAdminReminderService.go#L184)
- [`ams-server/utils/notificationJobs.go:52-63,114-127,263-272`](../../ams-server/utils/notificationJobs.go#L52)
- [`ams-server/utils/clickup.go:31-38`](../../ams-server/utils/clickup.go#L31)
- [`ams-server/go.mod:74`](../../ams-server/go.mod#L74)

### N3 · High · Saving reminder timing can restore removed recipients

**Reproduction and impact**

Open delivery settings and reminder policy in different sessions. Remove an address in the first. Save only timing from the older policy page. It resends the old recipients, list and assignees and SQL replaces all fields. Later reminders can again go to the removed address. An old settings form can likewise undo timing changes.

**Recommended fix**

Use field-specific writes or require the expected configuration revision for every save. Test interleaved edits from both pages and verify the next enqueued destinations.

**Evidence**
- [`ams-frontend-cloudscape/src/features/hr-admin/HRAdminReminderPolicyPage.tsx:98-104,175-180`](../../ams-frontend-cloudscape/src/features/hr-admin/HRAdminReminderPolicyPage.tsx#L98)
- [`ams-frontend-cloudscape/src/features/hr-admin/HRAdminNotificationConfigPage.tsx:75-83,98-105`](../../ams-frontend-cloudscape/src/features/hr-admin/HRAdminNotificationConfigPage.tsx#L75)
- [`ams-server/controllers/hrAdminController.go:1014-1021`](../../ams-server/controllers/hrAdminController.go#L1014)
- [`ams-server/db/queries/product_access.sql:118-125`](../../ams-server/db/queries/product_access.sql#L118)

### N4 · High · Fixing a missing destination does not recover that reminder

**Reproduction and impact**

Run a due scan with no email destination, then add one and rerun in the same tier. The first pass claims and commits a FAILED row without a job. A rerun uses the same key. The unique index and unconditional conflict skip return no row and enqueue nothing. The same problem affects ClickUp. For an expired item the tier may never change again.

**Recommended fix**

Distinguish configuration failures that never reached a provider from sent or uncertain attempts. Transactionally reclaim an eligible failed row and enqueue one job when corrected. Keep deduplication for pending and delivered jobs and test concurrent reruns.

**Evidence**
- [`ams-server/utils/emailService.go:112-129,140-174,211-219`](../../ams-server/utils/emailService.go#L112)
- [`ams-server/utils/hrAdminReminderService.go:176-189,193-231,318-320`](../../ams-server/utils/hrAdminReminderService.go#L176)
- [`ams-server/utils/notificationJobs.go:214-224,249-259`](../../ams-server/utils/notificationJobs.go#L214)
- [`ams-server/db/queries/notification_deliveries.sql:1-17,41-48`](../../ams-server/db/queries/notification_deliveries.sql#L1)
- [`ams-server/db/migrations/000035_notification_deliveries.up.sql:20-21`](../../ams-server/db/migrations/000035_notification_deliveries.up.sql#L20)

### N5 · High · Queued reminders can outlive their underlying obligation

**Reproduction and impact**

Pause delivery after an expiry or maintenance job is enqueued. Renew the record, archive its subject or complete the order before the next attempt. The workers send the original message or create a new task from stored arguments without checking the current cycle. This can ask operators to do work already completed. Filtering during the scan alone cannot prevent it.

**Recommended fix**

Include a cycle or version identifier and recheck eligibility just before dispatch. Record obsolete jobs as skipped with a reason. Cover a delayed first attempt and a retry after renewal, archive and completion.

**Evidence**
- [`ams-server/db/queries/hr_admin.sql:709-725`](../../ams-server/db/queries/hr_admin.sql#L709)
- [`ams-server/utils/hrAdminReminderService.go:246-258`](../../ams-server/utils/hrAdminReminderService.go#L246)
- [`ams-server/utils/emailService.go:199-210`](../../ams-server/utils/emailService.go#L199)
- [`ams-server/maintenance/notifications.go:32-43,57-72`](../../ams-server/maintenance/notifications.go#L32)
- [`ams-server/maintenance/work_orders.go:129-140`](../../ams-server/maintenance/work_orders.go#L129)
- [`ams-server/utils/notificationJobs.go:74-90,114-143`](../../ams-server/utils/notificationJobs.go#L74)

### N6 · Medium · A job retry can deliver a second message or task after a successful send

**Reproduction and impact**

Let the provider accept a message or task, then fail the database call recording SENT. The worker returns an error. A later attempt calls the provider again. The unique claim protects queue insertion only. The same issue exists if a worker stops after delivery and before job acknowledgement.

**Recommended fix**

Check persisted completion on retry, preserve a stable provider identity where supported and reconcile ambiguous outcomes before resending. For SMTP, explicitly track uncertain delivery and surface it for review. Test a provider success followed by a database failure.

**Evidence**
- [`ams-server/utils/notificationJobs.go:74-90,114-143,233-238,268-273`](../../ams-server/utils/notificationJobs.go#L74)
- [`ams-server/db/queries/notification_deliveries.sql:1-17,50-58`](../../ams-server/db/queries/notification_deliveries.sql#L1)

### N7 · Medium · A partial scan can be reported as completed

**Reproduction and impact**

Let candidate loading succeed, then let the scan deadline expire while opening or committing enqueue transactions. Per-item helpers log and return, but the parent counts candidates or increments processed before delivery handling. A manual run can return HTTP 200 and a success message even when some items have neither a job nor a failure row.

**Recommended fix**

Return per-item outcomes, propagate cancellation and report matched, queued, duplicate, failed and incomplete counts. Distinguish queue acceptance from eventual provider delivery. Test deadline expiry halfway through a batch.

**Evidence**
- [`ams-frontend-cloudscape/src/features/admin/SchedulerManagementPage.tsx:110-119`](../../ams-frontend-cloudscape/src/features/admin/SchedulerManagementPage.tsx#L110)
- [`ams-frontend-cloudscape/src/features/hr-admin/HRAdminSchedulerPage.tsx:94-103`](../../ams-frontend-cloudscape/src/features/hr-admin/HRAdminSchedulerPage.tsx#L94)
- [`ams-server/controllers/schedulerController.go:301-327`](../../ams-server/controllers/schedulerController.go#L301)
- [`ams-server/utils/emailService.go:221-249,328-366`](../../ams-server/utils/emailService.go#L221)
- [`ams-server/utils/hrAdminReminderService.go:108-115,147-168,238-268,276-309`](../../ams-server/utils/hrAdminReminderService.go#L108)

### N8 · Medium · Historical delivery rows display the latest expiry

**Reproduction and impact**

Send a reminder for date X and renew the source to date Y. Fetch the older delivery or failure through its scheduler API. The key still describes X, but the query obtains expiry from the current certificate or current HR version and now reports Y. This can make an old failed attempt appear to concern the new term.

**Recommended fix**

Snapshot the relevant date and source version at claim time. Return the snapshot for historical events. Identify unavailable legacy dates explicitly. Test success and failure rows across a renewal.

**Evidence**
- [`ams-server/db/queries/notification_deliveries.sql:1-16,94-112,165-181,236-250,304-319`](../../ams-server/db/queries/notification_deliveries.sql#L1)
- [`ams-server/utils/emailService.go:375-377`](../../ams-server/utils/emailService.go#L375)
- [`ams-server/utils/hrAdminReminderService.go:318-320`](../../ams-server/utils/hrAdminReminderService.go#L318)
- [`ams-server/controllers/schedulerController.go:56-78,128-150`](../../ams-server/controllers/schedulerController.go#L56)

### N9 · Low · A trailing comma creates an unintended expiry-day reminder

**Reproduction and impact**

Enter 30,7, in the default or type policy. Splitting and converting the empty last substring produces zero. The validators accept zero as a real day, so the stored schedule becomes 30, 7 and 0. The extra day can affect both the renewal queue and notification selection.

**Recommended fix**

Reject empty tokens before number conversion, or discard them consistently. Distinguish an explicitly entered 0 and test trailing and doubled commas.

**Evidence**
- [`ams-frontend-cloudscape/src/features/hr-admin/HRAdminRecordTypesPage.tsx:106-111,476-482`](../../ams-frontend-cloudscape/src/features/hr-admin/HRAdminRecordTypesPage.tsx#L106)
- [`ams-frontend-cloudscape/src/features/hr-admin/HRAdminReminderPolicyPage.tsx:39-44,79-84`](../../ams-frontend-cloudscape/src/features/hr-admin/HRAdminReminderPolicyPage.tsx#L39)
- [`ams-server/controllers/hrAdminController.go:48-55`](../../ams-server/controllers/hrAdminController.go#L48)
- [`ams-server/db/migrations/000055_hr_admin_renewal_status.up.sql:54-57`](../../ams-server/db/migrations/000055_hr_admin_renewal_status.up.sql#L54)
- [`ams-server/utils/hrAdminReminderService.go:332-344`](../../ams-server/utils/hrAdminReminderService.go#L332)
