# Define a consistent template revision and stable test identity

Status: closed
Labels: wayfinder:grilling
Assignee: maisa (Codex/root)
Parent: [Plan the Asset Management System bug fixes](../MAP.md)
Mode: HITL
Blocked by: [Protect published renewals from overlapping certificate edits](./03-certificate-write.md)

## Question

Which template components, tests and competency rules belong to a single revision, and which identities must survive an edit?

If two editors save different changes, how should omission differ from intentional removal? Specify the read snapshot for configuration and asset creation, how individual write routes participate and how a description-only change affects existing certificate links and retries.

**Proposed phase 1 regression check**

Interleave reads with rule replacement and save an older draft after a second editor adds a component. Verify complete rule sets on new assets, stable links on existing assets and a still-retryable unrelated approval.

**Planning references**

- [Saving an older template silently deletes a colleague's additions](../../../docs/audits/bug-audit.md#L296) · High (T1)
- [Unchanged template tests lose identity and invalidate pending renewals](../../../docs/audits/bug-audit.md#L311) · High (T2)
- [Loading during a template save can silently drop signer restrictions](../../../docs/audits/bug-audit.md#L330) · High (T3)

## Comments

### 13 December 2026 · Resolution, revised 14 December 2026

Cancel a stale template save and tell the operator to reopen the template and try again. Template changes apply to equipment created afterward. Existing equipment retains its certificates and signer requirements. A change to an existing certificate follows its own workflow.

#### Revision and test identity

- Give each template a single revision for its saved details, components, test assignments and competency rules. Read all of those together from one database snapshot. Capture that revision when the editor opens and compare it atomically on save. Bulk configuration and individual add, edit and delete routes use the same rule. A stale save leaves the current configuration intact and prompts the operator to reopen the template and try again. Background refresh must not silently adopt a newer revision for an old draft. [Bulk save](../../../ams-server/controllers/templateController.go#L191), [configuration read](../../../ams-server/controllers/templateController.go#L690), [individual routes](../../../ams-server/routes/protectedRoutes.go#L113)
- Distinguish explicit removal from an omitted item. Keep the identity of an unchanged component or test assignment and update only changed rows and rule links. A description-only edit must not delete and recreate tests. Retire a removed definition that is still referenced by installed equipment so certificates retain their origin. Exclude retired definitions from future equipment creation. Existing certificate rules and revisions stay intact, so an unrelated template change cannot invalidate a pending approval. [Current test replacement](../../../ams-server/controllers/templateController.go#L365), [certificate provenance foreign key](../../../ams-server/db/migrations/000014_add_uuid_shadow_foreign_keys.up.sql#L336), [certificate competency rules](../../../ams-server/db/migrations/000038_test_type_competency_categories.up.sql#L11)
- Create each new asset from one committed template revision. The asset, components, required certificates and copied signer rules must all come from that same configuration. If a workflow asks the operator to review a template preview, check its revision before creating the asset. A failed or incomplete read must never stand in for an empty signer restriction list. [Asset creation transaction](../../../ams-server/controllers/assetController.go#L205), [template spin-up](../../../ams-server/db/migrations/000049_centralize_display_id_allocator.up.sql#L236)

#### Rollout and evidence

1. Add revision-aware reads and writes while preserving existing read formats for compatibility. Route every template writer through the same conflict check. Upgrade the template editor and other maintained writers before enforcing the precondition. Older requests that cannot supply a revision must refresh after cutover. Preserve existing referenced IDs during upgrade. If a fallback cannot keep both the revision check and stable identities, pause template writes while using compatible reads.
2. In Go and PostgreSQL, interleave configuration reads and asset creation with a concurrent save. Verify each gets one complete configuration and signer rule set. Race a bulk edit with an individual write. Serialize template deletion with asset creation so the existing check for linked assets holds through deletion. Verify that omitted items are preserved, explicit removals affect future assets only, and existing certificates keep their test links, copied rules and retry eligibility after an unrelated edit. [Current template deletion guard](../../../ams-server/controllers/templateController.go#L468)
3. In Newman and Playwright, open the same template twice and add a test in one editor. Verify the other save is cancelled and the message asks the operator to reopen the template. Confirm the reopened form includes the newly added test, then verify a fresh edit and compare equipment created before and after it. Extend the [template integration suite](../../../ams-server/template_catalog_integration_test.go), [API collection](../../../tests/regression/api/template-catalog.postman_collection.json) and [browser suite](../../../tests/regression/e2e/template-catalog.spec.ts).

#### Effect on earlier and later decisions

Existing certificate edits and issuance still follow the [certificate revision decision](./03-certificate-write.md). Template project defaults follow the [project assignment decision](./02-project-identity.md). The handling of inactive competency assignments remains a separate decision. [Handle inactive competency rules without widening eligibility](./18-competency.md)
