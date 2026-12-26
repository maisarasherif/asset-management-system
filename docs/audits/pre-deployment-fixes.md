# Pre-deployment fixes for AMS and HR/Admin

**Status** — Implemented on `ws-btn`. Verify the release commit in one isolated run before deploying. A9 and I4 are additions to the [ranked audit](./bug-fix-plan.md).

| Finding | Acceptance criterion | Changes |
| --- | --- | --- |
| D1 | Both products suggest the last valid day when a month is shorter. | React |
| D2 | The expiring certificates API includes the entire expiry day and returns current status. | Go and SQL |
| D3 | Certificate views agree on the date when Dubai crosses midnight. | Go and SQL |
| N7 | Both schedulers distinguish committed jobs, skips, errors and interrupted scans. | Go and React |
| A4 | Deleting a type cannot silently remove an equipment classification. | PostgreSQL, Go and Catalog feedback |
| H3 | A stale document-number correction cannot overwrite a newer one. | SQL, Go and React |
| H4 | An open person, vehicle or company editor cannot change an archived or subsequently edited record. | SQL, Go and React |
| A9 | A stale project edit cannot reactivate an archived project or restore client access. | SQL, Go and React |
| A8 | A stale component edit cannot overwrite a newer save, even when staff edit different fields. | SQL, Go and React |
| T4 | Inactive signer requirements stay visible and enforced while unrelated template edits can be saved. | Go and React |
| A7 | Staff and clients see the same category placement within each catalog. | Go, SQL and PostgreSQL |
| I4 | Cancelling a non-routine work order credits confirmed returns to the original store exactly once. | Go, SQL and React |

### D1 · Month-end expiry suggestions

1. Extract the existing month-end calculation from the AMS renewal flow into a shared React date helper. Keep the original day when possible and otherwise use the last day of the target month.
2. Use it for new AMS certificates and renewable HR/Admin records wherever the forms suggest an expiry. Preserve permitted manual overrides, existing saved dates and Go validation. Leave generated certificate rules unchanged.
3. Test January 31 plus one month in ordinary and leap years, February 29 plus twelve months, August 31 plus one month and an ordinary date. In Playwright verify both products, compare with renewal suggestions and reload a saved manual override.

### D2 and D3 · Use the Dubai calendar day for certificate expiry

1. Capture today's date in Dubai once per request or scan. Use it for certificate status, list filters, counts, dashboard summaries, client views and publication. Check agreement with the existing Showcase and inspection rules. Preserve the calendar date printed on the certificate.
2. In the expiring API, compare expiry dates against an inclusive range from today through the configured alert window. Compute current status using the same rule as detail. A certificate is Expiring Soon from 30 days remaining through expiry day and Expired the following day. Preserve archive exclusions and rules for records without expiry. No migration or change to saved dates is needed.
3. In Go/PostgreSQL, fix the clock immediately before and after Dubai midnight on a UTC host. Cover yesterday, today, day 30 and day 31. In Newman verify membership, status and configurable range on the expiring API. In Playwright compare dashboard, client portal and certificate details for the same equipment. Include a month-end date from D1.

### N7 · Scheduler results for AMS and HR/Admin

1. Return outcomes from the Go reminder helpers to both schedulers. Count eligible records separately from delivery attempts per enabled channel. Count a job as queued only after River insertion and a successful PostgreSQL commit. Report a due email with no configured recipients as **Failed**, even when the list was deliberately cleared. Keep duplicate skips separate and preserve existing retry rules. Exclude disabled ClickUp from warnings.
2. Report **Completed with errors** for a finished scan with failures and **Incomplete** for an interrupted scan. Keep unattempted or unconfirmed work separate from confirmed failures. Preserve committed counts and stop on cancellation. Log the result for scheduled runs and return it to both scheduler pages for manual runs, retaining the existing response fields for compatibility. If the request itself times out, show that completion could not be confirmed. Queue acceptance does not confirm delivery.
3. In Go/PostgreSQL compare outcomes with committed River jobs after success, duplicate scans, insert or commit failure and interruption midway. In Newman and Playwright verify both schedulers report missing email recipients as failures with no email job queued, while disabled ClickUp produces no warning. Keep River retries and duplicate prevention unchanged.

### A4 · Protect equipment types in use

1. In a reversible migration, change the foreign key on `assets.equipment_type_id` from `ON DELETE SET NULL` to `ON DELETE RESTRICT`. Keep the existing restriction on `single_asset_equipment`. Preserve every existing assignment.
2. In the Catalog delete handler, count distinct assets using the type through either relationship, including retained references. Return HTTP 409 with the affected count. If an assignment wins the race after the count, handle the foreign key conflict as an in-use response too. Never clear assignments automatically.
3. Show the server message in Catalog, for example “Cannot delete Generators. 20 equipment records still use this type.” Allow deletion once staff have explicitly reassigned all references.
4. Test standalone, componentized and mixed usage, concurrent assignment and deletion, and deletion of an unused type. Verify rejected deletes preserve the type and every link after reload.

### H3 · Protect HR/Admin document-number corrections

1. Return the existing version row’s `updated_at` with the document number and version ID. Keep that exact value with the draft and send it unchanged on save, including when clearing a number. No schema migration is needed.
2. Keep the active record check and lock. Require the original timestamp and current version ID in the same SQL update that changes the number and advances the timestamp. Reject a missing timestamp. On conflict, return HTTP 409, cancel the edit and ask the user to reopen. Fetch the latest value on reopen. Never retry automatically.
3. In Go/PostgreSQL and Newman, verify ordinary correction, clearing, stale writes on the same version and rejection after renewal or archive. In Playwright, open two editors, save one correction and confirm the second fails. Reopen and verify the first correction remains.

### H4 · Protect HR/Admin people, vehicles and companies

1. Capture the existing `updated_at` value when each editor opens. Send that exact value on update, even if the list refreshes. Leave creation unchanged. No migration is needed.
2. Require the timestamp in Go. In each SQL update, match the ID, active status and original timestamp together and advance the timestamp on success. If the row no longer matches, distinguish a missing record from an archive or a newer edit. Return HTTP 409 for conflicts.
3. Cancel the stale save and refresh the list. For a newer edit, ask the user to reopen. For an archive, explain that the record is read-only. Preserve the archive details and linked history.
4. In Go/PostgreSQL and Newman cover all three subject types, including ordinary edits, stale saves, archive before save and a concurrent archive. In Playwright open two sessions, archive or edit in one, then save in the other. Verify the message and unchanged stored details after reload.

### A9 · Prevent unintended project reactivation

One administrator opens an active project. Another archives it. Saving a description change in the [old form](../../ams-frontend-cloudscape/src/features/admin/ClientAccessPage.tsx#L290) sends the original active status. The [project update](../../ams-server/db/queries/projects.sql#L60) matches only the ID, so [clients with active assignments](../../ams-server/db/queries/client_portal.sql#L25) can regain access.

1. Capture the project's existing `updated_at` when the editor opens. Preserve it across list refreshes and require it on every update, including archive and reactivation. No migration is needed.
2. Match the project ID and original timestamp in one SQL update and advance the timestamp on success. Reject missing timestamps. For a stale edit, return HTTP 409, cancel the save, refresh the list and ask the administrator to reopen. Allow deliberate reactivation from a freshly opened archived project.
3. In Go/PostgreSQL and Newman, verify stale and missing timestamps cannot change the project or restore visibility. Check the assigned client's list and direct equipment access. In Playwright, reproduce the two-editor scenario, verify the conflict and archived status after reload, then confirm intentional reactivation restores access for the assigned client.

### A8 · Protect component edits

1. Capture the component’s existing `updated_at` value when editing starts. Keep it with the original form values across background refreshes and submit it unchanged. No migration is needed.
2. Keep the existing asset lock. Require the original timestamp for PUT and PATCH and match it with the component ID in the SQL update. Advance the timestamp on success. Reject missing timestamps and return HTTP 409 for a stale edit. Cancel the save and ask the user to reopen. Never automatically merge or retry a stale edit.
3. In Go/PostgreSQL and Newman, cover missing and outdated timestamps, overlapping requests, and a fresh partial update that preserves omitted fields. In Playwright, open two editors, save a serial number correction, then try to change the location from the older form. Verify the first save survives and the location can be updated after reopening.

### T4 · Preserve inactive signer requirements

1. Show previously assigned inactive qualifications with an **Inactive** label. Keep them selected until an administrator explicitly replaces or removes them. Only offer active qualifications for new assignments.
2. In Go, compare each submitted requirement with the saved assignment on that same component and test before replacing the template configuration. Allow unchanged inactive assignments and reject new ones. Preserve the stale-template check. If removal is ambiguous, require the editor to reopen.
3. Keep certificates pending when no active signer qualifies. Enforce the saved restrictions for generated and external issuance. Template changes apply to future equipment only. No migration is needed.
4. In Go/PostgreSQL, Newman and Playwright, deactivate a qualification assigned to two components. Verify visibility, unrelated saves, one-at-a-time replacement and removal, rejection of new inactive assignments and both issuance paths. Confirm existing certificates retain their original requirements.

### A7 · Keep category placement consistent across staff and client views

1. Resolve the parent and ordering from the component's catalog membership in staff and client lists, searches and details. Use the shared dictionary as a fallback only for legacy components without a membership. Keep names shared and moves local to the selected catalog.
2. Require a parent in the same catalog for new or changed placements. Add the composite foreign key on `(scope_id, main_category_id)` with `NOT VALID` so existing invalid links remain untouched and deployment can proceed. Allow unrelated edits that preserve the existing placement. Defer full validation until any old inconsistencies are resolved separately.
3. In Go/PostgreSQL, upgrade a catalog containing an invalid link. Verify it survives unchanged, unrelated edits succeed and new cross-catalog assignments fail without partial writes. In Newman and Playwright, move a shared category in one catalog, compare staff and client results after reload and confirm the other catalog is unchanged. Cover the legacy fallback.

### I4 · Return parts to stock when cancelling a work order

Today, [cancellation](../../ams-server/maintenance/work_orders.go#L122) closes the order without crediting returned parts. Staff can no longer [correct usage](../../ams-server/maintenance/inventory.go#L130) after closure.

1. Keep the immediate deduction when usage is recorded. On eligible non-routine orders, show each usage entry, original store and current quantity in the cancellation dialog. Ask the operator to confirm the quantity physically returned for each entry, including zero. For two issued and one returned, credit one. Preserve the existing behavior for older requests that omit returns.
2. Under the existing work order lock, check that the order is still open and eligible. Reject duplicate entries, entries from another order, stale quantities and returns exceeding the current usage after corrections. Accept only nonnegative whole quantities. Derive store and part from the saved usage.
3. Reuse the stock correction logic. Save the cancellation, credits and separate history entries in one transaction. Roll back everything if any step fails. Preserve the original deductions and prevent duplicate credits on retry. Completed orders and their usage stay read-only. See the [return policy](../../.scratch/bug-audit-fixes/issues/22-stock-history.md).
4. In Go/PostgreSQL test concurrent cancellations, corrections, completion and rollback on a failed credit. In Newman cover zero, partial, full, omitted and invalid returns, including the same part from different stores. In Playwright cancel with a partial return, reload and verify the original store balance, history and closed order.

## Combined release check

From the isolated Fedora checkout as `ams_test_runner`, follow the [testing guide](../../tests/regression/TESTING_GUIDE.md) and run the [focused checks](../../tests/regression/run-pre-deployment-fixes.sh). The Go selection includes `TestPredeploymentUpgrade77And78` for the equipment and catalog constraints.

```bash
bash tests/regression/run-pre-deployment-fixes.sh
```

- **Go and PostgreSQL** — Upgrade a populated prior schema and verify existing links, deletion restrictions and concurrent writes. Inject scheduler errors and timeouts and compare counts with committed jobs.
- **Newman** — Check both scheduler responses, duplicate skips, the in-use conflict and successful deletion after reassignment. Round-trip permitted manual expiry dates.
- **Playwright** — Check expiry suggestions and overrides in both products, scheduler success and warning messages, and Catalog deletion feedback and persistence.
- **Release gate** — Require migration verification, all selected tests and isolated cleanup to pass. Record the tested commit and run evidence together before deployment.
