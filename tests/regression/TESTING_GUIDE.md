# AMS Testing Guide — Local and Remote Fedora

Authoritative guide, consolidated on 2 October 2026 from the isolated and Fedora staging guides and checked against the current `run-vps-isolated-tests.sh` and Playwright configuration. Maintain execution instructions here; the older guide files redirect to this document.

Use the maintained [isolated runner](./run-vps-isolated-tests.sh) for Go integration regression, Newman API checks, and Playwright browser workflows. Use the local and Fedora workflows below. These instructions do not establish that a server is configured or tests have passed.

## Where to run tests

Run Go regression, Newman API tests, and Playwright locally or in the isolated Fedora checkout. Use a focused run for diagnosis and the complete release profile when broader coverage is needed. Keep test databases and storage isolated in both environments.

## Focused Fedora command for every change

When handing off any implemented feature, fix, or update, include one copy-pasteable command to run its focused regression checks from the isolated Fedora test checkout as `ams_test_runner`. Provide it as part of the handoff, even if the checks already passed locally. The command should use the maintained runner and select the relevant Go tests, Newman collections, and Playwright cases. Disable layers that do not apply. If the change includes a database migration, include its focused upgrade check in the same command.

## Test layers and maintained files

| Layer | Checks | Maintained location |
| --- | --- | --- |
| Go regression | Backend behavior, database side effects, authorization/bypass protection, concurrency, and injected failures | `ams-server/integration_regression_test.go` and focused Go package tests |
| Newman/Postman | Real HTTP API requests, contracts, permissions, uploads, and prerequisite setup | `tests/regression/api/` |
| Playwright | Real user workflows, navigation, browser validation, and requests against the isolated application | `tests/regression/e2e/`; config in `ams-frontend-cloudscape/playwright.config.ts` |

Fixtures live in `tests/regression/fixtures/`; helpers live in `tests/regression/support/`. Use the maintained runner for combined execution. Old manual collections and standalone wrappers are not the authoritative execution path; validate them against the current API before reuse.

## Isolation and runner behavior

The runner reads `DATABASE_URL`, `SEED_ADMIN_EMAIL`, and `SEED_ADMIN_PASSWORD` from `ams-server/.env`. It derives maintenance/test URLs on that PostgreSQL server, preserving connection parameters and replacing database-name overrides, and creates a disposable `ams_e2e_<timestamp>` database. It does not need the normal application's data.

1. Check tools and the database name. For Playwright runs, copy the frontend into a temporary workspace owned by the test account and install dependencies there from the current lockfile. Then create the disposable database and apply all migrations.
2. If enabled, run `go test -count=1 -json ./...` with `APP_ENV=test`, `AMS_RUN_INTEGRATION=1`, and the disposable `DATABASE_URL`; recreate the database afterwards.
3. Seed an active `SUPER_ADMIN`, build/start the API, and verify its login.
4. Run selected Newman collections. They share the database during this stage; each collection must create its own prerequisites.
5. If Newman ran and Playwright is enabled, restart/recreate/reseed the API database before browser tests.
6. Type-check/build the frontend for the isolated API, serve its temporary build, and run selected Playwright specs.
7. On exit, stop the owned test processes, delete only journaled R2 objects under the unique run prefix, remove the temporary frontend workspace, and drop the database unless `KEEP_DB=1`. Cleanup failures return a nonzero exit; success is printed only afterwards.

Never run destructive regression against the normal application database. `DATABASE_NAME` must start with `ams_e2e_`; other names are rejected. The runner drops/recreates the selected test database, so use a fresh name for each run. Use a separate test checkout and one run at a time per checkout because Newman fixture generation writes to the checkout. Logs, journals, summaries, screenshots, traces, and HTML/JSON reports are retained under the printed `.vps-test-run/run.<suffix>/` directory.

The regression role must connect to the maintenance database (`postgres`), create/drop the disposable database, and execute migrations/test operations. Check these permissions before running; use a dedicated regression role where possible.

### Defaults

| Setting | Current default | Meaning |
| --- | --- | --- |
| `RUN_GO_REGRESSION` | `0` | Set `1` for Go integration regression. `RUN_REGRESSION` is the older fallback alias. |
| `RUN_NEWMAN` | `1` | Run selected API collections. |
| `RUN_PLAYWRIGHT` | `1` | Build frontend and run selected browser specs. |
| `DATABASE_NAME` | `ams_e2e_<timestamp>` | Disposable database. |
| `API_PORT` | `18082` | Test API base: `http://127.0.0.1:18082/v1`. |
| `FRONTEND_PORT` | `14175` | Test frontend: `http://127.0.0.1:14175`. |
| `RECLAIM_TEST_PORTS` | `0` | Fail on occupied ports. Explicit `1` permits stopping existing listeners on the configured test ports. |
| `KEEP_DB` | `0` | Set `1` to retain the last database state at exit. |
| `NEWMAN_COLLECTIONS` | Thirteen below | Space-separated repository-relative paths. |
| `E2E_SPECS` | Four below | Space-separated spec paths relative to the frontend directory. |
| `E2E_PROFILE` | `default` | `certificates-final` selects 12 browser specs. `maintenance-final` adds spare parts inventory, shared work orders, AMS Overview, Equipment Showcase, and the diving component workspace. Explicit `E2E_SPECS` overrides either profile. |
| `VERIFY_MAINTENANCE_UPGRADE` | `0` | Set `1` to rehearse the upgrade from migration 000056 before the fresh install. |

The runner still builds/starts the API and checks login for a Go-only invocation; it checks both test ports even with Playwright disabled. Flags select test layers, not a minimal infrastructure mode.

Default Newman collections:

```text
tests/regression/api/system-api-smoke.postman_collection.json
tests/regression/api/admin-surface-regression.postman_collection.json
tests/regression/api/routine-maintenance.postman_collection.json
tests/regression/api/spare-parts-inventory.postman_collection.json
tests/regression/api/shared-work-orders.postman_collection.json
tests/regression/api/ams-overview.postman_collection.json
tests/regression/api/template-catalog.postman_collection.json
tests/regression/api/client-asset-certificates.postman_collection.json
tests/regression/api/single-asset-equipment.postman_collection.json
tests/regression/api/equipment-showcase.postman_collection.json
tests/regression/api/hr-admin-product.postman_collection.json
tests/regression/api/password-recovery.postman_collection.json
tests/regression/api/generated-renewal-certificates.postman_collection.json
```

Default Playwright specs:

```text
../tests/regression/e2e/whole-app-regression.spec.ts
../tests/regression/e2e/hr-admin-product.spec.ts
../tests/regression/e2e/forgot-password.spec.ts
../tests/regression/e2e/generated-renewal-certificates.spec.ts
```

Other feature-specific and mocked specs are opt-in through `E2E_SPECS`. The whole-app spec covers route health and selected behavior, not every feature workflow. Mocked page tests do not replace real end-to-end feature checks.

### HR Training and Compliance Matrix

Run the focused gate from the repository root in the isolated Fedora test checkout. The runner applies migration `000061` to a disposable database and runs the existing HR/Admin suites with the matrix cases.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/hr-admin-product.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- Go uses [hr_training_matrix_integration_test.go](../../ams-server/hr_training_matrix_integration_test.go) to check scoped data, Viewer permissions, in-place correction, renewal, and preservation of the superseded issued number.
- Newman uses [hr-admin-product.postman_collection.json](./api/hr-admin-product.postman_collection.json), folder **05 Training and Compliance Matrix**. It creates its fixtures and checks expiry-only and names-only previews, Dubai dates, role boundaries, invalid input, and document-number changes.
- Playwright uses [hr-admin-product.spec.ts](./e2e/hr-admin-product.spec.ts). It creates an Emirates ID record through the UI, corrects and renews a passport number, checks the optional ID columns and source override, then downloads both formats. The browser report retains the files for the passport-only and no-ID selections. Review the PMS logo, table headers, dash values, and Dubai generation date. The spec also checks for omitted ID values within the downloaded files.

Before deployment, run the default broader regression with both selection overrides empty. The default runner already includes the HR/Admin collection and spec. Go discovers the focused file automatically, and the existing database reset covers Compliance Record Versions.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='' E2E_SPECS='' E2E_PROFILE=default \
bash tests/regression/run-vps-isolated-tests.sh
```

**Fedora run `run.YmvOQl`, 8 December 2026.** All 223 Go tests and Newman passed. The frontend type-check failed before Playwright started with missing Excel and PDF packages. Cleanup deleted 24 journaled objects and dropped `ams_e2e_20261208104132`. The runner exited with status 2.

**Fedora browser rerun, 8 December 2026.** The dependency refresh stopped with `EACCES` while removing an existing package from the checkout's `node_modules` and exited with status 243. The run stopped before creating a database or starting the browser.

The runner installs the locked dependencies into a fresh workspace inside the run directory and uses that workspace for the frontend build and Playwright. Local checks passed the type-checks, Vite build, and Playwright discovery and verified that cleanup preserves the browser artifacts.

**Fedora run `run.gkiBxn`.** The staged build and startup passed. Six of seven HR/Admin browser tests passed. The matrix test created the Emirates ID record and then stopped at a subject-name assertion that matched four rows. The assertion now identifies the created row using both the Record Type and the subject. The supplied log ends while the failure report is being served. Close it with Ctrl+C in the run terminal and check the cleanup summary before starting the next run.

**Fedora run `run.r9ptZ7`.** The focused test completed the preview and downloaded the PDF with Passport Number selected. Its file check failed because the PDF put the employee name on two lines and the test searched the raw drawing instructions for the full name. The PDF test helper now extracts text and joins wrapped lines within each cell. The supplied PDF passes the existing content checks with the updated helper. The test stopped before downloading Excel.

To repeat the focused matrix case, run this command from the Fedora test checkout:

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts --grep=renews.a.document.number' \
bash tests/regression/run-vps-isolated-tests.sh
```

**Fedora run `run.Hk0qfY`, 8 December 2026.** The focused Playwright test passed in 16.0 seconds, including the document-number renewal and both PDF and Excel exports for the passport-only and no-ID selections. Go and Newman were disabled for this rerun. Storage cleanup passed, the runner dropped `ams_e2e_20261208113318`, and the exit status was 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.Hk0qfY`.

**Fedora run `run.VFMzeZ`, 8 December 2026.** All 223 Go tests passed, with zero failures or skips. Newman and Playwright passed in the same run. Storage cleanup deleted 75 journaled objects, the runner dropped `ams_e2e_20261208114233`, and the exit status was 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.VFMzeZ`. That directory also contains `certificate-latency-summary.json` for successful, completed certificate requests.

### HR Training and Compliance Matrix Rev. 1

Run the HR/Admin gate from the repository root of the isolated Fedora test checkout after synchronizing the Rev. 1 changes.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/hr-admin-product.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- [Go](../../ams-server/hr_training_matrix_integration_test.go) covers the grouped preview, stale saves, same-version number and notes edits, retained history for document replacements, and reminder delivery counts before and after expiry changes.
- [Newman](./api/hr-admin-product.postman_collection.json) verifies the selected expiry and number, Role title, omitted record groups, and the single-save API.
- [Playwright](./e2e/hr-admin-product.spec.ts) verifies the Records form and matrix workflow, leading zeros, grouped PDF and Excel headers, A4 and A3 sizing, shrink-to-fit, row pagination, and Excel print settings. Review the retained PDF and Excel downloads together with the runner's cleanup and exit status.

The existing runner already selects these maintained suites and stages their current fixtures. Run the broader default regression command in the preceding section before deployment. Local verification covers the Go test build, frontend build, Playwright test discovery, and direct generation and inspection of synthetic PDF and Excel files.

**Fedora run `run.Ku6e0h`, 8 December 2026.** Go reported 223 passes and one failure. The runner stopped before Newman and Playwright, deleted 23 journaled objects, dropped `ams_e2e_20261208153530`, and exited with status 1. The supplied summary omits the per-test error. The new Go reminder case had a fixture that omitted the required Department. It now uses the shared Person fixture, which supplies an active Department. Rerun the HR/Admin gate above after synchronizing the fixture fix. The per-test log is `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.Ku6e0h/go-results.jsonl`.

**Fedora run `run.2Vph2c`, 8 December 2026.** Seven of eight HR/Admin Playwright tests passed, including the A3 pagination case. The remaining case saved the passport correction and stopped because its version assertion matched two Records rows for the same Person. The assertions now use the passport's exact record ID to check versions 1 and 2.

To repeat only the record editing and matrix export case, run:

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts --grep=renews.a.document.number' \
bash tests/regression/run-vps-isolated-tests.sh
```

**Fedora run `run.kVOGMR`, 8 December 2026.** All 224 Go tests passed with zero failures or skips, and Newman and Playwright passed in the same run. Storage cleanup deleted 75 journaled objects, the runner dropped `ams_e2e_20261208160034`, and the exit status was 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.kVOGMR`. The same directory contains `certificate-latency-summary.json` for successful, completed certificate requests.

**Post-deployment cleanup, 9 December 2026.** The user confirmed successful deployment. The local development prototype and its route were removed, port `5175` was closed, and the production frontend type-check and build passed.

### Training Matrix headers and expiry colors

Run from the repository root of the isolated Fedora test checkout:

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/hr-admin-product.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts --grep=training.matrix' \
bash tests/regression/run-vps-isolated-tests.sh
```

- [Go](../../ams-server/hr_training_matrix_integration_test.go) and [Newman](./api/hr-admin-product.postman_collection.json) cover missing and expired Dubai calendar dates in the matrix response.
- [Playwright](./e2e/hr-admin-product.spec.ts) checks centered preview headers, the **Expiry Date** and **S.N** labels, serial wrapping, and the date fills in the preview and A3 PDF. Dates before today are red, today through day 30 are amber, and days 31 through 60 are yellow. Missing dates and dates more than 60 days away use the standard cell background.

The existing runner already discovers these suites. Local checks passed the frontend build, Go test compilation, Playwright type-check, Postman script validation, and inspection of a synthetic PDF with centered headers, all three fills, and a wrapped serial number. The isolated live run is pending.

### Central maintenance and spare parts verification

Run the focused gate from the repository root of the isolated Fedora test checkout.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
VERIFY_MAINTENANCE_UPGRADE=1 \
NEWMAN_COLLECTIONS='tests/regression/api/routine-maintenance.postman_collection.json tests/regression/api/spare-parts-inventory.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/routine-maintenance.spec.ts ../tests/regression/e2e/spare-parts-inventory.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

The SQL fixtures exercise the upgrade from `000056` to the current schema on the runner's disposable database. The rehearsal checks the empty work-order and usage registers, carried-forward meters and due thresholds, active quarantine holds, the seeded warehouse, and cleanup scoped to legacy maintenance deliveries and queued jobs. Review `maintenance-upgrade.log` in the run evidence. The runner recreates the database for the regular fresh-install gates. The existing maintenance Playwright flag enables both maintenance specs. The backend tests cover staff and admin boundaries, plan evaluation, release, simultaneous last-unit consumption, corrections, and request retries.

The dedicated test files are `ams-server/maintenance_integration_test.go`, the two selected Newman collections, and the two selected Playwright specs. The runner registers the inventory collection and the `maintenance-final` profile.

For the broader gate, set `E2E_PROFILE=maintenance-final`, clear both selection overrides, and keep all three layers enabled. This adds the maintenance and inventory journeys to coverage for client access, single equipment, scheduler, and permissions. For supplemental asset-page mocks, select `E2E_SPECS='../tests/regression/e2e/refactored-pages-mocked.spec.ts --grep Asset(FormPage|WorkspacePage|.workspace)'` or run the complete spec.

Before production cutover, take a verified database backup and stop the old application writers and queue workers. Apply migrations, reconcile meters and quarantine, then start the new API and scanner. Restoring discarded test entries requires the backup. Collect pass, fail, and skip counts, cleanup and exit status, and the evidence directory.

**Local Windows evidence, 22 November 2026.** In `run.VDP4vL`, the populated upgrade rehearsal and all 209 Go tests passed with zero failures or skips. The subsequent Newman stage exposed an HR/Admin fixture that calculated Dubai renewal dates from the UTC day. After fixing that fixture, `run.ZErsie` passed all eight Newman collections with 556 assertions and all 25 browser tests. Both runs dropped their disposable databases. Storage cleanup deleted 25 and 52 journaled test objects respectively. The combined API and browser rerun exited with status 0. The supplemental asset-page mock run `run.RKPmYl` passed all five cases, dropped its disposable database, and exited with status 0.

**Focused Fedora VPS evidence.** Run `run.T9WRlD` passed 209 Go tests with zero failures or skips, the selected Newman collections, and all four maintenance and inventory Playwright tests in 39.6 seconds. Storage cleanup deleted 23 journaled objects, the runner dropped `ams_e2e_20261121210317`, and the command exited with status 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.T9WRlD`. The pasted summary covers the regression and cleanup stages. Confirm the populated upgrade rehearsal in the run's `maintenance-upgrade.log`.

### Shared inspection and maintenance work orders

Migration `000060` adds Inspection work orders for pending certificate slots and renewals due within 30 days. Publishing a certificate through generated or external approval closes its open Inspection work order. A failed upload or approval leaves that order open. The Dashboard shows the selected asset's open orders and links to the shared register.

Run the focused gate on a disposable database from the VPS test checkout.

```bash
cd /home/pms/ams-testing/asset-management-system

VERIFY_MAINTENANCE_UPGRADE=1 \
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/shared-work-orders.postman_collection.json tests/regression/api/routine-maintenance.postman_collection.json tests/regression/api/spare-parts-inventory.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/shared-work-orders.spec.ts ../tests/regression/e2e/routine-maintenance.spec.ts ../tests/regression/e2e/spare-parts-inventory.spec.ts ../tests/regression/e2e/whole-app-regression.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

The dedicated Go suite is `ams-server/shared_work_orders_integration_test.go`. Newman covers creation, filtering, starting, and rejection of manual completion. Playwright covers navigation from the AMS sidebar and Dashboard, filters, and access to the linked certificate. Go verifies the publication and retry path, renewal cycles, and the scheduled scan. Keep the run results and upgrade evidence before deployment.

**Local isolated evidence, 23 November 2026.** Run `run.us47zr` passed the populated upgrade rehearsal, 211 Go tests with zero skips, 98 Newman assertions across three collections, and all seven live browser tests. Cleanup deleted 23 journaled objects, dropped the disposable database, and exited with status 0. The affected mock passed in `run.bDZVJL` with successful cleanup. A separate disposable 59-to-60 probe backfilled a pending test and a due renewal, skipped a future renewal, and preserved all three certificates during rollback and reapply.

**Focused Fedora VPS evidence, 23 November 2026.** Run `run.JlqmIA` passed 211 Go tests with zero failures or skips, the selected Newman collections, and all seven live Playwright tests in 1.5 minutes. The browser run verified the shared register from the Dashboard and AMS sidebar alongside routine maintenance, quarantine, inventory, and whole-app navigation. Cleanup deleted 23 journaled objects, dropped `ams_e2e_20261123145706`, and exited with status 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.JlqmIA`.

**Broader release gate on Fedora**

Run from the VPS test checkout. The empty selection overrides restore all maintained Newman collections and the broader browser profile.

```bash
cd /home/pms/ams-testing/asset-management-system

E2E_PROFILE=maintenance-final NEWMAN_COLLECTIONS='' E2E_SPECS='' \
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
bash tests/regression/run-vps-isolated-tests.sh
```

**Broader Fedora VPS evidence, 23 November 2026.** Run `run.7VHB84` passed the `maintenance-final` gate for `ams-wo`. All 211 Go tests passed with zero failures or skips, Newman passed, and all 26 Playwright tests passed in 6.0 minutes. Cleanup removed 75 journaled objects, dropped `ams_e2e_20261123150739`, and exited with status 0. The run and its certificate timing report are in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.7VHB84`.

**Production smoke check after deployment.** Sign in to the AMS Dashboard as staff, open **Inspection and Maintenance → Work Orders**, and verify that the **Inspection** and **Maintenance** filters load the expected jobs. On the Dashboard, confirm the **Work Orders** panel links to the register filtered to the selected asset.

### AMS Overview

Run both commands as the configured test OS account from the Fedora testing checkout at /home/pms/ams-testing/asset-management-system.

**Focused check.** Go verifies the Dubai date boundaries, totals and pagination for all four work-order filters, next-service ordering, and the active whole-asset quarantine reason. Newman exercises the same list contracts. Playwright covers the larger certificate pie and its hover and keyboard details, the Work Orders columns and pagination, the shared operating-hours scale before and after the threshold is reached, the responsive asset photo and detail layout, certificate links, and the related Dashboard smoke checks. Go and Newman also check the asset photo, meter reading, and work-order fields used in the revised cards.

```bash
cd /home/pms/ams-testing/asset-management-system
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/ams-overview.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/ams-overview.spec.ts ../tests/regression/e2e/shared-work-orders.spec.ts ../tests/regression/e2e/whole-app-regression.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

**Broader check.** The maintenance-final profile includes AMS Overview with the existing certificate, inspection, and maintenance journeys. Empty overrides restore the maintained collections and specs.

```bash
cd /home/pms/ams-testing/asset-management-system
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_PROFILE=maintenance-final NEWMAN_COLLECTIONS='' E2E_SPECS='' \
bash tests/regression/run-vps-isolated-tests.sh
```

**Local isolated verification, 23 November 2026.** Go passed 220 tests with zero failures or skips in run.kEfQb6. Newman passed all 45 assertions across 33 requests in run.U20t9z. Both dedicated Playwright journeys passed in run.PmsHtI, including chart hover and keyboard details, meter updates, and certificate links. Shared-register navigation and both whole-app smoke checks passed in run.n7uBE8. Each completed run dropped its isolated database and cleaned up its journaled storage objects.

**Focused Fedora VPS evidence, 23 November 2026.** Run `run.epFR7G` passed all 220 Go tests with zero failures or skips, the AMS Overview Newman collection, and all five Playwright checks in 1.1 minutes. Cleanup deleted 23 journaled storage objects, dropped `ams_e2e_20261123170237`, and exited with status 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.epFR7G`.

**Broader Fedora VPS evidence, 23 November 2026.** Run `run.ruMoFK` passed the `maintenance-final` gate for the AMS Overview update. All 220 Go tests passed with zero failures or skips, Newman passed, and all 28 Playwright checks passed in 6.3 minutes. Cleanup deleted 75 journaled storage objects, dropped `ams_e2e_20261123170609`, and exited with status 0. Run evidence and `certificate-latency-summary.json` are in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.ruMoFK`.

**Overview card layout follow-up.** The frontend build, lint on the changed dashboard files, Go compilation, Newman collection validation, and Playwright discovery of five focused checks passed locally. The runner already includes the dedicated suites through the existing collection selection and the maintenance-final profile.

**Overview card layout focused Fedora evidence, 23 November 2026.** Run `run.VYdGTi` passed all 220 Go tests with zero failures or skips, Newman, and all five Playwright checks in 1.1 minutes. Cleanup deleted 23 journaled storage objects, dropped `ams_e2e_20261123173754`, and exited with status 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.VYdGTi`.

**Overview card layout broader Fedora evidence, 23 November 2026.** Run `run.V0ednb` passed the `maintenance-final` gate with 220 Go tests, zero Go failures or skips, Newman, and all 28 Playwright checks in 6.3 minutes. Cleanup deleted 75 journaled storage objects, dropped `ams_e2e_20261123174257`, and exited with status 0. Run evidence and `certificate-latency-summary.json` are in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.V0ednb`.

#### Asset details alignment

The focused Playwright spec checks that Next service sits below Working hours and Open datasheet sits below the asset photo at desktop and narrow widths. Run as `ams_test_runner` from the Fedora testing checkout.

```bash
cd /home/pms/ams-testing/asset-management-system
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/ams-overview.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

**Status.** The frontend build, lint, and discovery of the two Overview Playwright tests passed locally. Fedora run `run.EG08Ym` passed both Overview Playwright tests in 21.6 seconds. Storage cleanup passed, the runner dropped `ams_e2e_20261123180619`, and the exit status was 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.EG08Ym`. The focused check for this layout fix is complete.

#### Overview chart hover details

The focused Playwright run covers the certificate callouts, label-only legends, and hover and keyboard details for both charts. It also checks the operating-hours values after a meter update and for assets without an hour-based service threshold. Run as `ams_test_runner` from the Fedora testing checkout.

```bash
cd /home/pms/ams-testing/asset-management-system
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/ams-overview.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

**Status.** The frontend build, lint on the dashboard components, and discovery of both Overview Playwright tests passed locally. Fedora run `run.B1CYra` passed both Overview Playwright tests in 22.8 seconds. Storage cleanup passed, the runner dropped `ams_e2e_20261123203925`, and the exit status was 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.B1CYra`. The focused check for this chart update is complete.

**Certificate popup footer follow-up.** The focused command above now checks that the whole-chart total is absent when opening a certificate slice by mouse or keyboard. The frontend build, lint, and discovery of both Overview Playwright tests passed locally. The focused Fedora run recorded below also passed the certificate popup footer checks.

#### Operating hours Cloudscape bar chart

The Overview Playwright spec checks the red meter reading and blue service remainder in one Cloudscape stack, the native legend and details popup, and the threshold line after the meter reaches its service value. It also checks the chart for an asset without a service threshold. Run as `ams_test_runner` from the Fedora testing checkout.

```bash
cd /home/pms/ams-testing/asset-management-system
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/ams-overview.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

**Status.** The frontend build, lint on the chart component, and discovery of both Overview Playwright tests passed locally. The first two focused Fedora runs passed pagination and the certificate popup checks and failed the operating-hours mouse-hover assertion. A local Chromium reproduction showed that an SVG gridline intercepted the mouse event at the center of the red bar. With pointer events disabled on decorative lines inside this chart, hovering both segments displayed 40 h, 100 h, and 60 h remaining at 1440 px and 320 px. The keyboard popup and Escape dismissal also passed. The focused Fedora rerun passed both Overview Playwright tests in 22.3 seconds. Storage cleanup passed, the runner dropped `ams_e2e_20261123211749`, and the exit status was 0. The pasted output ended before the run ID. The focused check is complete.

#### Certificate pie chart count and percentage

The dedicated Go test and Newman collection check the validity counts that feed the chart. The Overview Playwright spec checks the singular and plural count-only callouts, the labeled Count and Percentage rows on hover and by keyboard, and dismissal with Escape. Run as `ams_test_runner` from the Fedora testing checkout.

```bash
cd /home/pms/ams-testing/asset-management-system
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/ams-overview.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/ams-overview.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

**Status.** Frontend type checking and lint, Go test compilation, Newman collection and script validation, and discovery of both Overview Playwright tests passed locally. The first Fedora browser run passed work-order pagination and failed on the certificate tooltip wrapper's visibility. The failure snapshot showed both tooltip values. The existing `maintenance-final` profile already includes these tests.

#### Certificate tooltip Playwright rerun

The revised test checks both visible rows inside the tooltip after hover and keyboard navigation. It also checks that moving the mouse away or pressing Escape removes the tooltip. Run as `ams_test_runner` from the Fedora testing checkout.

```bash
cd /home/pms/ams-testing/asset-management-system
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/ams-overview.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

**Status.** Local checks matched both revised row assertions against the Fedora snapshot and discovered both Overview Playwright tests. The focused Fedora browser rerun is pending. This correction is confined to the Playwright assertions, and the runner already registers the spec.

### Template component category filter

The configured component table and its Category filter use category labels from all catalog scopes. Go and Newman verify that the catalog scope list includes both fixture scopes and that two mappings of the same category keep their distinct scope IDs in a saved template. Playwright checks that changing scope while adding a component preserves the entered name, description, and assigned test. It then saves the component and verifies that filtering by the alternate category shows the matching row.

Run as `ams_test_runner` from the Fedora testing checkout.

```bash
cd /home/pms/ams-testing/asset-management-system
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/template-catalog.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/template-catalog.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

**Status.** The initial Fedora browser run stopped at Save. The snapshot showed that changing scope had cleared the component name. A local reproduction confirmed that an uncached scope selection replaced the editor with the page loading view. After the fix, the editor stayed mounted and selected the correct category options. Frontend type checking and lint, Go test compilation, Newman collection validation, and Playwright test discovery passed locally.

**Fedora VPS evidence, 1 December 2026.** Run `run.IDUVA1` passed the focused gate. All 222 Go tests passed with zero failures or skips, Newman passed, and the template and catalog Playwright spec passed. Cleanup deleted 23 journaled storage objects, dropped `ams_e2e_20261201055311`, and exited with status 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.IDUVA1`. Testing for this fix is complete. The broader `maintenance-final` and `certificates-final` profiles include the browser spec and run the collection through the default Newman selection.

#### Main category filter in template configuration

Go and Newman verify the main category ID on scoped category mappings. Playwright checks that a main category includes components from both catalog scopes, narrows the Category dropdown, retains a compatible selection, clears an incompatible selection, and restores all rows when filters are cleared.

Run as `ams_test_runner` from the Fedora testing checkout.

```bash
cd /home/pms/ams-testing/asset-management-system
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/template-catalog.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/template-catalog.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

**Status.** A local check of the filter logic passed for main and child categories, legacy category IDs, search, pagination reset, and clearing filters. Frontend type checking and lint, Go test compilation, Newman collection validation, and Playwright test discovery also passed. The runner already includes these dedicated suites.

**Fedora VPS evidence, 5 December 2026.** Run `run.GgN7Rx` passed the focused gate. All 222 Go tests passed with zero failures or skips, and Newman and Playwright passed. Cleanup deleted 23 journaled storage objects, dropped `ams_e2e_20261205110735`, and exited with status 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.GgN7Rx`. Testing for this update is complete.

### Porto shell and HR/Admin polish

Run the focused gate from the repository root of the isolated Fedora test checkout containing the current release candidate. The isolated runner uses a fresh test database and cleans up its own services and storage objects.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/ams-overview.postman_collection.json tests/regression/api/hr-admin-product.postman_collection.json tests/regression/api/template-catalog.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/ams-overview.spec.ts ../tests/regression/e2e/hr-admin-product.spec.ts ../tests/regression/e2e/template-catalog.spec.ts ../tests/regression/e2e/shared-work-orders.spec.ts ../tests/regression/e2e/whole-app-regression.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- Go and Newman verify asset-scoped certificate ordering before pagination and confirm that the HR/Admin totals agree across subject groups and renewal states. The dedicated coverage is in [AMS Overview Go](../../ams-server/ams_overview_integration_test.go), [HR/Admin Go](../../ams-server/hr_admin_integration_test.go), [AMS Overview Newman](./api/ams-overview.postman_collection.json), and [HR/Admin Newman](./api/hr-admin-product.postman_collection.json).
- [AMS Overview Playwright](./e2e/ams-overview.spec.ts) checks the certificate queue placement and expiry, selected-asset context, and expanded sidebar workflows alongside the overview charts. [HR/Admin Playwright](./e2e/hr-admin-product.spec.ts) checks the breadcrumb and live compliance totals alongside subject browsing, renewal, permissions, and training-matrix exports. The template and catalog browser check covers navigation through the Configuration disclosure. The whole-app and work-order checks cover route and shared-shell behavior.
- The runner's existing selections cover these suites. The broader gate uses the `maintenance-final` profile so it includes AMS Overview and the HR/Admin journeys alongside the other maintained release checks. Use the configured Fedora test checkout for release verification.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_PROFILE=maintenance-final NEWMAN_COLLECTIONS='' E2E_SPECS='' \
bash tests/regression/run-vps-isolated-tests.sh
```

**Local Windows Go evidence.** Run `run.p4hvTW` tested `ams-wo` base `342bc07` with the uncommitted UI and test changes. Go reported 225 passed, zero failed, and zero skipped. Port 14175 became unavailable before API startup, so Newman and Playwright did not run in this attempt. Cleanup deleted 23 journaled test objects and dropped `ams_e2e_20261211000216`. The runner exited with status 1. Local evidence is under `C:/Users/maisa/.codex/worktrees/20261211-porto-ui-gate/asset-management-system/.vps-test-run/`.

**Local Windows Newman and browser evidence.** Run `run.FvgKae` repeated the focused command with `RUN_GO_REGRESSION=0 API_PORT=19082 FRONTEND_PORT=15175 PLAYWRIGHT_BROWSER_CHANNEL=msedge npm_config_prefer_offline=true`. All three Newman collections passed with 183 requests, 120 assertions, and zero failures. TypeScript and Vite built successfully. Playwright reported 12 passed and two failed. The HR/Admin journey still expected the mobile navigation to open on resize, and the shared work-order journey expected the old sidebar caption. The updated assertions exercise opening and closing the mobile drawer and locate the rendered Inspection & maintenance heading by role. After closing the failure report on Windows, the runner exited with status 127. Cleanup deleted one journaled test object and dropped `ams_e2e_20261211000945`.

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
API_PORT=19182 FRONTEND_PORT=15275 PLAYWRIGHT_BROWSER_CHANNEL=msedge npm_config_prefer_offline=true \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts ../tests/regression/e2e/shared-work-orders.spec.ts --grep=(without.AMS.asset.context|shared.inspection.and.maintenance.register)' \
bash tests/regression/run-vps-isolated-tests.sh
```

**Local Windows browser rerun.** Run `run.HAzOyX` passed both corrected journeys with zero failures or skips. All 14 focused browser journeys have passing evidence across the two runs. Cleanup found zero journaled objects and dropped `ams_e2e_20261211002108`. The runner exited with status 0.

**Local Windows `maintenance-final` evidence.** Run `run.to8uxp` used `API_PORT=19282 FRONTEND_PORT=15375 PLAYWRIGHT_BROWSER_CHANNEL=msedge npm_config_prefer_offline=true` with the broader command above. Go passed all 225 tests with zero failures or skips. Newman passed ten collections and stopped in the generated renewal collection at the original-PDF checksum assertion. The API returned HTTP 200 and the hash of the uploaded 632-byte file. Git had converted line endings in the Windows checkout, changing the 596-byte fixture. The fixture now has a Git `-text` attribute, and `git -c core.autocrlf=true cat-file --filters HEAD:tests/regression/fixtures/sample-certificate.pdf` produces the expected bytes with the current working-tree attribute. Playwright did not run after the Newman failure. Cleanup deleted 40 journaled objects and dropped `ams_e2e_20261211002519`. The runner exited with status 1.

The local broader retry used `RUN_GO_REGRESSION=0 API_PORT=19382 FRONTEND_PORT=15475 PLAYWRIGHT_BROWSER_CHANNEL=msedge npm_config_prefer_offline=true` with the same profile and empty selection overrides. Run `run.77gDJL` passed all 11 Newman collections with 835 requests, 663 assertions, and zero failures. Playwright reported 28 passed and two failed with zero skips. The updated session test opens Account in the header. The updated client portal test targets the asset heading because the same asset name also appears in the sidebar picker. After closing the failure report, cleanup deleted 52 journaled objects and dropped `ams_e2e_20261211003439`. The runner summary recorded exit status 127.

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
API_PORT=19482 FRONTEND_PORT=15575 PLAYWRIGHT_BROWSER_CHANNEL=msedge npm_config_prefer_offline=true \
E2E_SPECS='../tests/regression/e2e/auth-cookie-session.spec.ts ../tests/regression/e2e/client-asset-certificates.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

Run `run.SfqgqJ` passed all four session and client portal tests with zero failures or skips. Cleanup found zero journaled objects and dropped `ams_e2e_20261211005125`. The runner exited with status 0. Across the local runs, all 30 broader browser checks have passing evidence.

**Fedora VPS evidence.** Run `run.VcfRuK` passed the broader `maintenance-final` gate. Go passed 225 tests with zero failures or skips, Newman passed, and Playwright passed all 30 tests across 14 specs in 7.4 minutes. Cleanup deleted 75 journaled storage objects and dropped `ams_e2e_20261210210624`. The runner exited with status 0. The run and its certificate timing report are in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.VcfRuK`.

### Compact Overview certificate queue

Run from the isolated Fedora test checkout at `/home/pms/ams-testing/asset-management-system`. The existing runner selects the Overview API collection and Playwright spec in the `maintenance-final` gate.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/ams-overview.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/ams-overview.spec.ts ../tests/regression/e2e/shared-work-orders.spec.ts ../tests/regression/e2e/routine-maintenance.spec.ts ../tests/regression/e2e/whole-app-regression.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

[Go](../../ams-server/ams_overview_integration_test.go) and [Newman](./api/ams-overview.postman_collection.json) cover asset scoping and expiry ordering across five-row queue pages. [Playwright](./e2e/ams-overview.spec.ts) checks the narrow-screen order, the queue beside Operating hours on wide screens, the compact columns and pagination, and the relocated datasheet and meter actions. For visual review, check both layouts with long certificate names and inspect the filters at the narrowest supported width.

Before deployment, run the broader release gate with the default selections.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_PROFILE=maintenance-final NEWMAN_COLLECTIONS='' E2E_SPECS='' \
bash tests/regression/run-vps-isolated-tests.sh
```

Local static checks passed for the production build, dashboard lint, Go test compilation, the four focused Playwright specs' TypeScript checks, and Newman collection syntax. Live verification and visual review are pending for this revision.

**Fedora focused run `run.uHrjOU`.** Playwright reported seven passed and one failed in 1.4 minutes. Both AMS Overview journeys, all three routine maintenance journeys, shared work-order navigation, and the client smoke test passed. The admin smoke test still looked for the removed Asset Details card. Its failure snapshot shows the dashboard heading and all four current panels. The smoke test now checks the dashboard heading and those panels. The supplied excerpt ends at the Playwright failures, so the final cleanup status is pending confirmation. If the failure report is still serving, stop it with Ctrl+C in the original runner terminal and verify cleanup before starting the retry.

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/whole-app-regression.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

### Sidebar sizing and Asset Directory workspace

Run the focused checks from the root of the configured Fedora test checkout containing this change. The isolated runner covers all three layers and handles its disposable database and storage.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/template-catalog.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/ams-overview.spec.ts ../tests/regression/e2e/template-catalog.spec.ts ../tests/regression/e2e/routine-maintenance.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- [Go catalog tests](../../ams-server/template_catalog_integration_test.go) and [Newman catalog checks](./api/template-catalog.postman_collection.json) verify configured ordering before pagination. Go also checks that changing a category order updates the result and that the default component list still returns the latest component first.
- [AMS Overview](./e2e/ams-overview.spec.ts) checks that a long name and its asset reference stay inside the rail, the Configuration and Management controls fit, and the shell footer is gone. [Template and catalog](./e2e/template-catalog.spec.ts) checks the rendered parent/category order, filter options, and separation between the filters and list at 390, 1024, and 1440 pixels. [Routine maintenance](./e2e/routine-maintenance.spec.ts) updates working hours from the dashboard, opens the scoped work-order register from the workspace menu, and checks the next due reading on Routine Maintenance Plans. The opt-in [mocked workspace spec](./e2e/refactored-pages-mocked.spec.ts) also covers the menu navigation and the removal of the maintenance summary.
- During visual review, check the sidebar with a long selected asset name and both sections expanded. Check the component filters, list, and certificate area on a narrow and wide viewport. Run the broader gate before deployment with its default selections. The runner already includes the affected live specs and collection in `maintenance-final`.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_PROFILE=maintenance-final NEWMAN_COLLECTIONS='' E2E_SPECS='' \
bash tests/regression/run-vps-isolated-tests.sh
```

Local static checks passed for SQLC generation, Go test compilation, the frontend production build and focused lint, strict TypeScript checking of the three live Playwright specs, and Newman JSON and script validation. The mocked spec introduced zero TypeScript diagnostics against its four pre-existing diagnostics. The live runner and visual review are pending for this change.

### Asset Directory component navigator and certificates

Run the focused checks from the isolated Fedora checkout at `/home/pms/ams-testing/asset-management-system`.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/template-catalog.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/template-catalog.spec.ts ../tests/regression/e2e/single-asset-equipment.spec.ts ../tests/regression/e2e/whole-app-regression.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- [Go catalog integration](../../ams-server/template_catalog_integration_test.go) and [Newman catalog collection](./api/template-catalog.postman_collection.json) exercise the existing catalog-ordered component API, including selection by one category and pagination.
- The [catalog browser spec](./e2e/template-catalog.spec.ts) checks the open path for the selected component, distinct heading colors, the category-only popup, and a real certificate in the four-column table and narrow card layout. The existing single-equipment and whole-app specs cover the neighboring routes. For a visual pass, compare the implemented screen with the approved comp using long category, component, and certificate names.
- The runner already discovers the Go test and selects the maintained collection and browser specs in `maintenance-final`.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_PROFILE=maintenance-final NEWMAN_COLLECTIONS='' E2E_SPECS='' \
bash tests/regression/run-vps-isolated-tests.sh
```

Static checks passed for the production build, focused lint, Go test compilation, Newman scripts and payloads, browser-spec TypeScript, and Impeccable's layout scan. Live browser and Fedora verification are pending.

### Asset Directory lazy component loading and wide layout

Run the focused gate from `/home/pms/ams-testing/asset-management-system` on the Fedora testing VPS after the checkout includes the change.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/template-catalog.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/template-catalog.spec.ts ../tests/regression/e2e/single-asset-equipment.spec.ts ../tests/regression/e2e/whole-app-regression.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- [Go catalog integration](../../ams-server/template_catalog_integration_test.go) checks the order of categories, consecutive API pages inside one category, and whether an explicit category narrows asset-wide search. [Newman catalog checks](./api/template-catalog.postman_collection.json) exercise the category and search requests against the same asset.
- [Catalog browser coverage](./e2e/template-catalog.spec.ts) checks that a category with 21 rows scrolls without component pagination, the old page parameter clears, unopened categories make no row requests, and search finds a component in an unopened category. It checks workspace and certificate layouts at 390, 1024, 1440, and 1920 px. The [mocked workspace coverage](./e2e/refactored-pages-mocked.spec.ts) serves the category outline for its asset fixture.
- For visual review, open an asset with several categories and enough rows to scroll. Expand a branch and select a component near the bottom. Verify that the details and certificates remain alongside the navigator on desktop and that the certificate cards and the Component filters popup remain usable at phone width.

Run the broader gate before deployment. The runner already includes the dedicated tests in `maintenance-final`.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_PROFILE=maintenance-final NEWMAN_COLLECTIONS='' E2E_SPECS='' \
bash tests/regression/run-vps-isolated-tests.sh
```

The production build, focused lint, Go test compilation, catalog browser spec type checking, Newman payload and script validation, and Impeccable layout scan passed locally. Live Fedora regression and browser visual review are pending.

### Equipment Showcase

Migration `000062` adds an optional catalog type for componentized assets. Standalone equipment keeps its existing type. Go and Newman exercise both representations, catalog ordering and photos, overview counts, and type filters combined with reference lookup. Playwright covers keyboard selection, the shared quarantine and certificate statuses, inline equipment editing, serial lookup, certificate actions, the empty type, retry, and layout at 390, 1024, 1440, and 1920 px.

Migration `000064` adds the optional Catalog cover URL. The Showcase spec saves and reopens a cover in Catalog, then checks that the type card uses it and the individual card uses the asset photo. For a cover-only browser check, set `E2E_SPECS='../tests/regression/e2e/equipment-showcase.spec.ts'` in the isolated runner command.

**Local Windows evidence, 11 December 2026.** The Go stage of `run.1o2dBj` passed all 228 tests with zero failures or skips. The default frontend port could not be bound on Windows, so the remaining layers ran separately on alternate ports. Newman passed 15 assertions in `run.jtAeS3`. Playwright passed the Showcase journey and both whole-app checks in `run.c689QM`. Evidence is under `.vps-test-run/` in the test checkout.

Run from the configured isolated Fedora checkout. If the default ports cannot be bound, set `API_PORT` and `FRONTEND_PORT` to verified free ports and leave `RECLAIM_TEST_PORTS=0`.

```bash
GO_TEST_RUN='^Test(EquipmentShowcase|SingleAssetEquipmentCreationRegression|TemplateConfigurationAndSpinUpRegression|UpdateAsset|PatchAsset|CreateCertificate|PatchCertificateStatus)$' \
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/single-asset-equipment.postman_collection.json tests/regression/api/equipment-showcase.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/equipment-showcase.spec.ts ../tests/regression/e2e/single-asset-equipment.spec.ts ../tests/regression/e2e/shared-work-orders.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

Run the broader release gate from the isolated Fedora checkout.

```bash
GO_TEST_RUN='' RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_PROFILE=maintenance-final NEWMAN_COLLECTIONS='' E2E_SPECS='' \
bash tests/regression/run-vps-isolated-tests.sh
```

#### Diving Systems and Equipment Showcase

Migration `000065` preserves existing types, assigns untyped template records to the Diving Systems view and lists the remaining untyped assets under **Equipment Showcase → View unclassified equipment** for admin assignment. The first matching Catalog type appears by default in Showcase. Classified machines have a protected equipment record for serial numbers and whole-machine certificates. Their individual components retain their own certificates. An optional external certificate number records the issuer’s reference.

The focused run checks the directory split, admin assignment, comma-separated batches, duplicate rejection, Excel paste, serial search, and certificate management. Run the standalone collection first because it cleans up its test type before Showcase uses the same sort order. The broader `maintenance-final` command above is the release gate.

**Targeted Windows evidence for migration `000065`.** In `run.k2TZj6`, 7 Go tests, 49 Newman assertions and the standalone equipment and shared work-order browser checks passed. The Showcase check exposed the global sidebar selection on Diving Systems. The next run exposed a clipped assignment menu. After both fixes, the Showcase check passed in `run.78PXPG`, including admin assignment. Both isolated databases and test storage were cleaned up. The complete release gate was not run for this change.

**Local Windows evidence, 12 December 2026.** The full Go suite passed 228 tests in `run.y7bCq2`. The focused collection passed 20 Newman assertions and Playwright passed all three checks in `run.2c0Wip`. A separate populated migration rehearsal upgraded from `000062` to `000063` and rolled back to `000062`, preserving the existing Diving Systems catalog row and its asset assignment.

#### Showcase count with shared browser fixtures

The Fedora run `run.OCbnkO` passed 31 of 32 browser tests. The Showcase assertion expected one asset, and the browser showed two because AMS Overview had already created eligible equipment in the shared database. The Showcase test now checks that its own fixtures increase the starting count by exactly one. It also checks that the individual compressor appears while the complete dive spread and unclassified pump stay outside the Showcase.

The isolated Windows replay `run.8WHbCa` passed all three browser tests, with both AMS Overview tests running before the Showcase test.

Run from the isolated Fedora checkout to replay the contributing spec and the Showcase journey against the same database:

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/ams-overview.spec.ts ../tests/regression/e2e/equipment-showcase.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

### App-wide search and filtering

Go integration tests cover matches beyond the first 100 rows, filtered counts, Dubai expiry status, component and certificate scope, access grants, maintenance, and catalog filters. The HR/Admin and client-certificate Newman collections verify filtered responses and client access revocation. The existing Playwright specs check filter navigation, search text clearing on reload, and client searches against the real stack.

Run the focused gate as the test account from the VPS test checkout:

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/hr-admin-product.postman_collection.json tests/regression/api/client-asset-certificates.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts ../tests/regression/e2e/client-asset-certificates.spec.ts ../tests/regression/e2e/template-catalog.spec.ts ../tests/regression/e2e/routine-maintenance.spec.ts ../tests/regression/e2e/scheduler-management.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

Then run all maintained API collections and the extended browser profile:

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='' E2E_SPECS='' E2E_PROFILE=certificates-final \
bash tests/regression/run-vps-isolated-tests.sh
```

Keep each run's counts, cleanup outcomes, exit status, and evidence path. After both gates pass, use the normal deployment command and smoke-check the HR/Admin, AMS and client lists. The search update uses the existing database schema.

Focused VPS evidence from 20 November 2026. Newman passed and all 10 Playwright tests passed in 2.4 minutes. Go was skipped. Storage cleanup deleted 1 journaled object, the runner dropped `ams_e2e_20261120111734`, and the run exited with status 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.LqJkoc`.

Extended VPS evidence from 20 November 2026. All 203 Go tests passed with zero failures or skips, Newman passed, and all 22 Playwright tests passed in 5.5 minutes. Storage cleanup deleted 75 journaled objects, the runner dropped `ams_e2e_20261120112213`, and the run exited with status 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.lk0TSB`. Certificate request timings are in `certificate-latency-summary.json` in that directory. Both isolated VPS gates passed. Production deployment and smoke checks are pending.

### Step 8 final certificate regression and timing evidence

Prepared 4 October 2026 on `certgen`. Step 7 remains verified across run.2zwEuQ (192 Go passes, no failures/skips; Newman passed) and run.Xnlhcs (four dedicated browser journeys passed). **Step 8 implementation and verification are complete. run.yNbzjh passed 194 Go tests (0 failures/skips), Newman, all four dedicated Playwright journeys and both cleanup gates after the empty-heading correction. The corrected long PDF has been rendered and inspected successfully. Broader browser coverage retains combined passing evidence across the earlier runs.** The latest evidence entries below combine run.47x15g, the subsequent 17-of-18 browser profile, the corrected HR/Admin rerun run.VEpZ2d and supplemental run.5mSUXv. This is combined evidence, not a claimed single all-green run.

Recovery and abandonment from issuance history now invalidate the preview panel's saved-approval status. Failed approvals remain observable without continuous polling. A completed or abandoned approval clears its previous PDF review, confirmation and failure message; abandonment displays its retained number and terminal state. Go adds an HTTP status-contract case for recovered/abandoned records, Newman adds two status requests, and Playwright exercises both transitions without reloading the certificate page. No PDF template, schema, numbering or permission changes were made.

Dedicated files updated:

- `ams-server/generated_renewal_certificates_integration_test.go`
- `tests/regression/api/generated-renewal-certificates.postman_collection.json` (400 requests after the final empty-heading correction)
- `tests/regression/e2e/generated-renewal-certificates.spec.ts` (four journeys discovered)

The runner now offers `E2E_PROFILE=certificates-final`. It selects these 11 maintained specs: `whole-app-regression`, `hr-admin-product`, `generated-renewal-certificates`, `client-asset-certificates`, `single-asset-equipment`, `routine-maintenance`, `template-catalog`, `user-management-permissions`, `scheduler-management`, `auth-cookie-session`, and `api-auth-smoke`. Static discovery lists **18 tests**, including four dedicated certificate journeys and the supplemental session-expiry mock. The profile supplies the existing isolated credentials, client/maintenance trigger flags and guarded issuance fault secret. These specs supplement certificate coverage with related catalog, asset, access, notification and product workflows. The broader profile is opt-in because normal implementation runs intentionally use smaller selections; it is required for final certificate verification.

After reviewing/committing/pushing and synchronizing the changes yourself, run **as `ams_test_runner`, without sudo, from `/home/pms/ams-testing/asset-management-system`**:

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='' E2E_SPECS='' E2E_PROFILE=certificates-final \
bash tests/regression/run-vps-isolated-tests.sh
```

Empty overrides restore the maintained seven-collection selection and the profile's 11 specs, even if previous focused selections were exported. Explicit nonempty `E2E_SPECS` overrides the profile. Go still requires `RUN_GO_REGRESSION=1` and discovers all backend package tests. The existing shared Go harness/reset, system API smoke and whole-app spec were reviewed and need no edits for this UI cache/status change; the dedicated files cover it, while the final run executes the shared baselines. SQLC regeneration is unnecessary because SQL did not change. Report hosting on failure and scoped R2/database cleanup remain enabled.

Then rerun the **three changed supplemental CertificateDetailPage mock cases** from Step 6 as a separate gate. The full mock suite includes unrelated pages; these three relevant cases are selected explicitly and supplement the real stack:

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/refactored-pages-mocked.spec.ts --grep CertificateDetailPage' \
bash tests/regression/run-vps-isolated-tests.sh
```

Both runs must finish their selected gates and cleanup successfully. Report actual Go pass/fail/skip counts, each Newman collection's assertions/failures, browser results, storage deletion/database cleanup and exit status, plus both run evidence paths. A storage-backed skip does not satisfy certificate verification. On failure, inspect the automatically hosted report, then Ctrl+C to allow cleanup; exit 130 from report interruption does not mean the tests passed.

The dedicated collection records compact successful request timings in its existing Newman log. The browser spec attaches `certificate-request-timings.json` and retains per-test JSON in `certificate-timings/`. After selected suites pass, `support/certificate-latency-summary.py` prints and writes **`certificate-latency-summary.json`** under that run's evidence directory. It groups Newman/browser measurements by preview, generated issuance, external renewal and retry, reporting count, minimum, nearest-rank p50/p95 and maximum milliseconds. The layers use Newman response time and Playwright request-to-response-end duration respectively; these are different observations and remain separate. Only HTTP 200 previews and completed publication/retry responses count. Controlled fault requests, errors and pending work are excluded; repeated idempotent successful requests remain included, so retry timings include both recovery and completed retries. No credentials, tokens, URLs or document IDs enter these timing artifacts.

Return the printed timing table or summary JSON from the successful final run. Missing operation samples require investigation before declaring the timing evidence complete. Small functional-test samples describe this VPS/R2 run; they are not a load benchmark or an SLA, and there is no arbitrary latency pass/fail threshold. On failed runs, raw browser timing attachments and Newman log lines remain available; the combined summary may not have been produced yet. These measurements add no production instrumentation or extra application requests.

Finally, review report PDF attachments for both own ADMIN and competent-person issuance, matching approved previews, long text/pagination and recovered stored documents. Confirm the approved layout, signature proportions, Unicode, dates/validity and footer; the final issued document changes the `XX` placeholder to its allocated number. Existing dedicated tests recheck snapshots and stored bytes after source/signature edits and exclude other identities from ordinary ADMIN issuance. Return any remaining visual issue before feature sign-off.

Static verification passed: frontend TypeScript/Vite build, Go compile-only test binary/vet, strict dedicated-spec TypeScript, Playwright discovery, Postman SDK/JSON/script syntax, Python/Bash syntax and diff whitespace. No live suites or servers were run by Codex; changes remain uncommitted/unpushed. Suggested commit: `fix(certificates): synchronize recovery state and prepare final regression`.

### Storage and external effects

The test API and Go run override:

```text
APP_ENV=test
ALERT_RECIPIENT_EMAIL=""
CLICKUP_API_TOKEN=""
CLICKUP_LIST_ID=""
```

The API also uses the disposable `DATABASE_URL`, test port/frontend origin, seeded credentials, and default `LOGIN_RATE_LIMIT=200`. The notification overrides disable ordinary expiry email/ClickUp delivery; they do not prove those integrations work or isolate every future external service. Add equivalent controls for new external effects.

The runner keeps the configured `R2_S3_*` bucket/credentials and uses real R2 calls. It requires all five storage settings, uses a unique `ams-e2e/<UUID>/` prefix, and journals upload intentions before each storage request. The prefix and journal require `APP_ENV=test` and an explicit `ams_e2e_` database. Normal uploads with both test settings unset retain their current keys. Use configuration approved for the run; dedicated test storage is the usual default. For generated renewal certificates, the user explicitly authorized their already-configured R2 bucket as-is. Do not request another bucket or overwrite that configuration. Make it available to Go and the API, use unique test-owned objects, and verify upload/read/delete. Record created keys before database cleanup and delete only those objects, never unrelated documents/signatures or an entire shared bucket.

Go storage-backed tests can skip when required settings are absent. Newman upload requests may fail rather than skip. For unrelated features, select an explicit subset avoiding storage. For certificate issuance, provide test storage: skipped signature/PDF paths do not satisfy the step's gate.

## Remote Fedora setup

Use the remote Fedora checkout for verification on the server environment. Local isolated test runs can also verify the same revision.

### Connect and select the test checkout

Replace the placeholders with the agreed server account and repository path:

```bash
ssh FEDORA_USER@FEDORA_HOST
cd /path/to/asset-management-system
git branch --show-current
git rev-parse HEAD
git status --short
```

The repository does not document the SSH hostname, account, or remote checkout path. Obtain those values before connecting. The runner does not perform SSH or copy/deploy code. Ensure the separate test checkout contains the exact change being validated; record its commit and uncommitted changes. For copied uncommitted work, verify the tested diff matches the feature diff. Keep this checkout separate from a live service checkout.

Run the suite on Fedora after connecting. Localhost addresses refer to that server, not the workstation. Headless tests require no KDE session, desktop, public URL, or port forwarding.

### Install and check prerequisites

The original server guide targets Fedora 44 KDE. Install base tools as an administrator:

```bash
sudo dnf install -y git golang nodejs npm postgresql curl python3 sed
sudo npm install -g newman
```

Install migrate as the test account:

```bash
go install -tags 'postgres' github.com/golang-migrate/migrate/v4/cmd/migrate@latest
export PATH="$HOME/go/bin:$PATH"
```

Add the PATH export to that account's shell profile if needed. Verify Go satisfies `ams-server/go.mod` (currently `go 1.25.4`) and Node satisfies packages installed from the frontend lockfile; distribution defaults may differ.

From the repository root, install the browser binaries for the locked Playwright version as the test account:

```bash
playwright_package="$(node -p "'@playwright/test@' + require('./ams-frontend-cloudscape/package-lock.json').packages['node_modules/@playwright/test'].version")"
npx --yes --package "$playwright_package" playwright install --with-deps
```

If automatic OS dependency installation is unavailable on Fedora, resolve dependencies reported by Playwright on the host and rerun browser installation. The test account must be able to use its browser cache. Record the working tool versions.

```bash
command -v psql migrate go node npm npx newman curl python3 sed mktemp
psql --version
migrate -version
go version
node --version
npm --version
newman --version
```

The runner requires `psql`, `migrate`, `go`, `npm`, `npx`, `curl`, `python3`, `sed`, and `mktemp` even for targeted runs; Newman is required when enabled. Port diagnostics/reclamation use `ss`, `lsof`, or `fuser` when available. SQLC is a development prerequisite when changing SQL queries, not a runner prerequisite.

### Test environment file

Create `ams-server/.env` in the separate test checkout with approved test-host configuration. Do not commit or print credentials. Include:

```text
DATABASE_URL=postgres://...
SEED_ADMIN_EMAIL=...
SEED_ADMIN_PASSWORD=...
SECRET_KEY=...
R2_S3_ENDPOINT=...
R2_S3_REGION=...
R2_S3_ACCESS_KEY_ID=...
R2_S3_SECRET_ACCESS_KEY=...
R2_S3_BUCKET=...
```

R2 settings must reference the storage approved for this run; use the user's existing configured bucket for this feature. The runner derives its database URL from this file; merely exporting another `DATABASE_URL` does not change the source URL it reads. PostgreSQL may be on another host, but the URL must identify the intended server for disposable testing. The test account needs a writable checkout and run directory, Go and npm caches, and access to the Playwright browser cache.

### PostgreSQL peer authentication and Unix sockets

For peer authentication, the OS account must match the PostgreSQL role unless `pg_ident.conf` maps it. For example:

```text
DATABASE_URL=postgres://ams_test_runner@/ams_db?host=/var/run/postgresql&sslmode=disable
```

The runner preserves the socket parameters and derives:

```text
postgres://ams_test_runner@/postgres?host=/var/run/postgresql&sslmode=disable
postgres://ams_test_runner@/ams_e2e_<timestamp>?host=/var/run/postgresql&sslmode=disable
```

If a dedicated test account is needed, an administrator can create it:

```bash
sudo useradd --system --create-home --shell /bin/bash ams_test_runner
sudo -u postgres psql
```

In psql:

```sql
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ams_test_runner') THEN
        CREATE ROLE ams_test_runner LOGIN CREATEDB;
    ELSE
        ALTER ROLE ams_test_runner CREATEDB;
    END IF;
END $$;
\q
```

Log in as that account and verify maintenance connectivity:

```bash
sudo -iu ams_test_runner
psql "postgres://ams_test_runner@/postgres?host=/var/run/postgresql&sslmode=disable" -c "select current_user, current_database();"
cd /path/to/asset-management-system
```

Provision a writable separate checkout and install dependencies/browser binaries for the same account running tests. Use an existing dedicated regression role if available, granting it `CREATEDB` only where needed. Password authentication requires its own configured connection rather than the peer-account example.

### Ports and network behavior

The frontend helper binds to `127.0.0.1`. Tests/probes address the API at `127.0.0.1`, but the current API uses `router.Run(":" + port)` and listens on all interfaces. Use host network restrictions to keep test API ports private; public firewall openings are unnecessary.

Use free test ports. `RECLAIM_TEST_PORTS=0` is the default; explicit `1` permits stopping existing listeners. Exit cleanup stops only the run's owned process IDs. Do not use live-service ports. Alternate ports:

```bash
API_PORT=18083 FRONTEND_PORT=14176 RECLAIM_TEST_PORTS=0 \
RUN_GO_REGRESSION=1 bash tests/regression/run-vps-isolated-tests.sh
```

Check listeners:

```bash
ss -ltnp 'sport = :18082 or sport = :14175'
```

## Run all three layers

From the repository root on Fedora or a configured local test host:

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
bash tests/regression/run-vps-isolated-tests.sh
```

This enables Go, Newman, and Playwright explicitly. Without flags, Go is off. A final success message applies only to selected checks and does not establish that skipped paths ran.

## Targeted commands

Use the smallest relevant selection first, then the complete relevant collection/spec and broader suite. These commands retain the runner's isolated migrations, API startup/login check, and cleanup.

### Go integration regression

Go layer only:

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=0 RUN_PLAYWRIGHT=0 RECLAIM_TEST_PORTS=0 \
bash tests/regression/run-vps-isolated-tests.sh
```

For a single Go test, first prepare a migrated disposable database (for example, retain one using the cleanup section), and export its full URL as `TEST_DATABASE_URL` in the test shell. Run from the repository root. This direct command validates the database name before invoking Go and preserves test-only flags outside the build path:

```bash
(
  cd ams-server
  python3 - <<'PY'
import os
import re
import subprocess
from urllib.parse import parse_qs, unquote, urlsplit

url = os.environ.get("TEST_DATABASE_URL", "")
parts = urlsplit(url)
name = unquote(parts.path.lstrip("/"))
for key in ("dbname", "database"):
    if any(value != name for value in parse_qs(parts.query, keep_blank_values=True).get(key, [])):
        raise SystemExit("Database query override must match the disposable database path")
if parts.scheme not in {"postgres", "postgresql"} or not re.fullmatch(r"ams_e2e_[A-Za-z0-9_]+", name):
    raise SystemExit("Set TEST_DATABASE_URL to the prepared disposable database URL")
env = os.environ.copy()
env.update(APP_ENV="test", DATABASE_URL=url, AMS_RUN_INTEGRATION="1",
           ALERT_RECIPIENT_EMAIL="", CLICKUP_API_TOKEN="", CLICKUP_LIST_ID="")
raise SystemExit(subprocess.run([
    "go", "test", "./...", "-run", "^TestUploadCertificateFileRejectsOversizeFile$",
    "-count=1", "-v",
], env=env).returncode)
PY
)
```

This advanced direct command does not provision/drop the database or start the API. It uses test storage from the shell/test checkout; verify and clean up its side effects and database afterwards. Confirm the intended test appears: a filter matching no tests is not coverage. The runner sets `AMS_RUN_INTEGRATION=1`; direct integration runs without it can skip. Storage checks have a separate gate.

Do not put test-only `-run` or `-count` flags in `GOFLAGS` for the maintained runner: it also invokes `go run` and `go build`, which reject those flags. Use `GO_TEST_RUN` for a targeted regular expression. It applies only to `go test`. Leave it unset or empty for the complete Go suite. For the normal isolated workflow, use the Go-layer command above.

### Newman API regression

All default collections, no Go/browser tests:

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=1 RUN_PLAYWRIGHT=0 RECLAIM_TEST_PORTS=0 \
bash tests/regression/run-vps-isolated-tests.sh
```

One maintained collection:

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=1 RUN_PLAYWRIGHT=0 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/client-asset-certificates.postman_collection.json' \
bash tests/regression/run-vps-isolated-tests.sh
```

The runner uses the repository root as Newman's working directory and injects `baseUrl`, `adminEmail`, and `adminPassword`. Multipart file paths resolve from that directory. The system smoke and generated renewal collections read the tracked 11 MiB `oversize-certificate.pdf` fixture to test the 10 MB upload limit. The runner only needs read access to the fixture directory.

### Playwright browser regression

Default browser specs only:

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
bash tests/regression/run-vps-isolated-tests.sh
```

One existing real feature spec:

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/client-asset-certificates.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

For multiple specs, provide one space-separated value. Paths are relative to `ams-frontend-cloudscape`, where Playwright runs. The config is headless, uses one worker/no parallel execution, zero retries, a 120-second test timeout, list/HTML reports, screenshots on failure, and retained failure traces. `PLAYWRIGHT_BROWSER_CHANNEL` can select an installed browser channel; otherwise use the installed Playwright browser.

The runner supplies:

```text
PLAYWRIGHT_BASE_URL=http://127.0.0.1:14175
PLAYWRIGHT_API_BASE_URL=http://127.0.0.1:18082/v1
PLAYWRIGHT_ADMIN_EMAIL=<seeded email>
PLAYWRIGHT_ADMIN_PASSWORD=<seeded password>
PLAYWRIGHT_RUN_ROUTINE_MAINTENANCE_TRIGGER=1
PLAYWRIGHT_RUN_CLIENT_PORTAL_TRIGGER=1
```

The frontend build receives `VITE_API_BASE_URL=http://127.0.0.1:18082` (origin without `/v1`); API helpers receive the base including `/v1`. Custom ports update these automatically. The standalone Playwright config's fallback port is not the isolated runner's frontend port.

## Test every completed feature step

After each feature update or fix, put the testing requirements under a named section in this guide. Include the same requirements in the final chat response with copy-paste commands, the working directory, the checks already completed, and any focused or broader checks still required. Link directly to that section from the chat response. If applicable checks are complete, say so in both places.

After every new or changed feature, create or update its dedicated test files in all three layers:

| Layer | Dedicated feature file |
| --- | --- |
| Go | `<feature>_integration_test.go` or another feature-specific `_test.go` in the appropriate backend package |
| Newman | `tests/regression/api/<feature>.postman_collection.json` |
| Playwright | `tests/regression/e2e/<feature>.spec.ts` |

Extend existing dedicated files when changing a feature. Shared smoke/whole-app checks supplement this coverage, rather than replacing it. Include successful paths, relevant roles, invalid input, state transitions, and introduced edge cases; do not create empty placeholders.

Review `run-vps-isolated-tests.sh` for every feature and update it where needed: collection/spec registration, fixtures, test services/configuration, environment gates, and cleanup. Applicable maintained feature suites belong in the broader run; document the reason and exact command for any intentionally opt-in suite. Go files inside the backend module are already discovered by `go test ./...`, so registration alone needs no script change for that layer. Keep this guide/README current and explain in the final report when no runner change was necessary.

For generated renewal certificates, deliver each step as a vertical slice with UI, API, persistence/storage, and focused tests. Codex prepares tests and exact commands, performs scoped static/build checks, and hands off the slice. The user synchronizes that change to the VPS and runs Go/Newman/Playwright. Record returned results and fix failures in the same slice; the user reruns before advancing. This is a gate per completed slice, not a full-suite run after each file edit. Label live checks pending until actual user results arrive.

1. Establish isolated services and a baseline; report unrelated baseline failures separately.
2. Add/update focused Go checks, a self-contained Newman collection, and a real browser spec for the slice.
3. Run targeted checks covering relevant roles, successful/rejected requests, and side effects.
4. Where PDFs are produced, extract content and visually verify branding, signatures, numbering, dates, and pagination.
5. Run the complete relevant collection/spec before advancing. Skipped or mocked workflow paths do not establish end-to-end coverage.
6. Run the broader maintained suite plus relevant opt-in feature specs before merge/deployment.

During implementation, select new collections/specs explicitly with `NEWMAN_COLLECTIONS`/`E2E_SPECS`; before feature completion, register applicable maintained suites in runner defaults or document the reason and exact command for intentional opt-in execution. The planned generated-certificate suites are not implemented yet; their planned filenames are not proof of coverage.

Follow [development rules](../../rules.md): consider updates to `ams-server/integration_regression_test.go`, `tests/regression/api/system-api-smoke.postman_collection.json`, and `tests/regression/e2e/whole-app-regression.spec.ts`, alongside focused suites; explain when a listed file needs no change. The user performs live verification for this feature. Documentation-only edits need link/command checks rather than live regression.

Each Newman collection creates its own prerequisites; include project-backed and warehouse assets where assignment affects behavior. Cover relevant branches within the focused suite. Fix the first setup failure before downstream blank-ID requests.

Playwright should use role/label selectors scoped to dialogs/rows when needed. API setup may create expensive prerequisites, but exercise delivered actions through the real UI. Gate destructive/threshold-triggering workflows explicitly and enable them only in isolated execution. New gates must be documented/passed to the process; the two existing gates do not enable future ones.

Use controlled test infrastructure or narrow Go rendering/storage interfaces for failure injection, rather than public production failure-trigger endpoints. Regenerate sqlc after SQL source changes. Run relevant frontend build/lint checks; the isolated runner does not run lint automatically.

## Logs, reports, and cleanup

The exit trap stops owned services, cleans journaled test objects, removes temporary frontend output, and drops the disposable database. Verify the printed cleanup results; object/database failures make the run fail. It retains run logs/binaries/journals, the oversize fixture, and Playwright reports/results. Preserve failure evidence for diagnosis, then deliberately remove generated artifacts and keep them out of the feature diff. Keep `.env`, seeded credentials, login-response tokens, and sensitive reports private.

| Location | Evidence |
| --- | --- |
| `.vps-test-run/run.<suffix>/api.out.log`, `api.err.log` | API output/errors |
| `.vps-test-run/run.<suffix>/frontend.out.log`, `frontend.err.log` | Frontend output/errors |
| `.vps-test-run/run.<suffix>/frontend-install.log` | Frontend dependency installation |
| `.vps-test-run/run.<suffix>/*-ready.curl.log` | Last readiness error |
| `.vps-test-run/run.<suffix>/summary.txt`, `go-summary.txt`, `go-results.jsonl` | Layer/cleanup outcomes and actual Go counts/skips |
| `.vps-test-run/run.<suffix>/*.postman_collection.json.log` | Newman request/assertion summaries |
| `.vps-test-run/run.<suffix>/storage-objects.txt`, `storage-cleanup.log` | Run-owned object intents and deletion outcomes |
| `.vps-test-run/run.<suffix>/cleanup.env` | Private cleanup retry settings; includes database credentials |
| `.vps-test-run/run.<suffix>/playwright-report/` | Browser HTML report |
| `.vps-test-run/run.<suffix>/playwright-artifacts/` | Failure screenshots/traces and test artifacts |

View a saved report on the test host:

```bash
cd ams-frontend-cloudscape
npx playwright show-report ../.vps-test-run/run.EXAMPLE/playwright-report --host 127.0.0.1
```

For remote evidence, use an authorized SSH tunnel or copy reviewed artifacts to the workstation; do not expose reports publicly. Remove sensitive data before sharing.

Retain the last disposable database for diagnosis:

```bash
KEEP_DB=1 RUN_GO_REGRESSION=1 RECLAIM_TEST_PORTS=0 \
bash tests/regression/run-vps-isolated-tests.sh
```

Stage resets still occur; `KEEP_DB=1` preserves exit state, not every stage. Afterwards, connect to the same PostgreSQL maintenance database using approved authentication, verify the exact retained `ams_e2e_*` name from output, and drop only that database. Do not use bare `dropdb` against an assumed default PostgreSQL host.

For interrupted runs, inspect ports/process command lines, stop only identified test processes, and check retained databases/test objects. Avoid broad process-name kills on a shared server. Use a fresh database name next time.

## Troubleshooting

| Symptom | Check/action |
| --- | --- |
| Missing command | Install the listed tool for the test account; check PATH for Go binaries/Newman. |
| PostgreSQL/peer-auth failure | Verify maintenance connectivity, OS/DB account or mapping, socket/host parameters, and regression-role `CREATEDB`. |
| Fresh database migration failure | Fix migration/seed setup; continue using disposable databases. |
| First login/setup request fails | Check credentials, active roles/sessions, and catalog/category fixture contracts before downstream blank-ID requests. |
| Upload/signature/PDF failure or skip | Check dedicated storage config, permissions/connectivity, and cleanup; distinguish skip from success. |
| Occupied port | Inspect its owner and choose free ports rather than reclaiming a live listener. |
| API listening but readiness fails | Inspect API/curl logs, database startup errors, proxies, and selected URLs. Runner sets `NO_PROXY`/`no_proxy` and uses `curl --noproxy "*"`. |
| Fedora browser startup/install failure | Verify browser cache ownership and install missing OS dependencies reported by Playwright. |
| Frontend cannot reach API | Check origin versus `/v1`, build URLs, trace, and API logs. |
| Unexpected browser skips | Check spec gates and selection; skipped workflows are not coverage. |

While the runner is active, probe its configured ports:

```bash
curl --noproxy '*' http://127.0.0.1:18082/v1/health
curl --noproxy '*' http://127.0.0.1:14175
```

Use the chosen ports; the frontend exists only during Playwright's stack. Readiness failures print recent logs.

## Local Windows verification

From the repository root, use Git Bash to run the isolated suite. The example uses installed Chrome and the complete release profile. Set the runner layer flags and suite selectors to focus on a change.

```powershell
& 'C:\Program Files\Git\bin\bash.exe' -c 'RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 E2E_PROFILE=maintenance-final RECLAIM_TEST_PORTS=0 PLAYWRIGHT_BROWSER_CHANNEL=chrome bash tests/regression/run-vps-isolated-tests.sh'
```

If the default ports are occupied or unavailable, set `API_PORT` and `FRONTEND_PORT` to free ports. If `python3` resolves to the Windows Store alias, use a temporary shim or PATH entry for a real Python executable.

Run the frontend TypeScript check and production build from `ams-frontend-cloudscape`. The build script runs `tsc -b` before Vite.

```powershell
npm run build
```

## HR/Admin dashboard on `hr-db`

Run these gates on the remote Fedora test checkout at the intended revision as
`ams_test_runner`. The three HR/Admin suites are already registered. Migration
`000055_hr_admin_renewal_status` installs the shared expiry view and date
function. The isolated runner applies it and journals the replacement document
uploaded by the Newman collection.

**1. Directory browsing, document dates, and refresh across UAE midnight**

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/hr-admin-product.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts --grep @dashboard-browse' \
bash tests/regression/run-vps-isolated-tests.sh
```

**First VPS handoff result, 19 November 2026.** The operator reported 200 Go tests passed, 0 failed, and 0 skipped. Newman and Playwright both passed. Storage cleanup deleted 24 journaled objects, the runner dropped `ams_e2e_20261119081731`, and the process exited with status `0`.

Remote evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.WwDXCS`. The handoff targeted `hr-db` at `3407eff`. The supplied summary omitted the checked-out revision, suite selectors, Newman assertion count, and Playwright test count.

**2. Complete HR/Admin regression, including quick renewal and timezones**

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/hr-admin-product.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

Inspect the desktop and mobile `vehicle-dashboard` attachments in the
Playwright report. The browser journeys use UTC, Asia/Dubai and America/New_York.
The New York case also supplies two historical event timestamps for its
summer/winter display assertions.

**Second VPS handoff, first attempt.** Playwright reported 3 passed and 3 failed.
All three timezone cases saved the renewal and reopened its expiry date, then
failed on the version-history GET. The test reused the setup token after a
second admin login replaced it. The corrected test reads history using the
browser session cookie. Repeat the full command above to verify version
history and the subsequent event-time and daylight-saving assertions.
The supplied excerpt did not include the run directory, Go or Newman totals,
cleanup results, or process exit status.

**Second VPS handoff, second attempt.** Playwright reported 5 passed and 1 failed.
Dubai and New York passed, including both New York daylight-saving cases. UTC
passed renewal, document dates and version history before the vehicle Updated
timestamp assertion failed. A local formatter check reproduced the mismatch
for the reported instant: the Node runner expected `8:53 AM GMT+0` and
Chromium rendered `8:53 AM GMT`. The corrected assertion formats the API
instant in Chromium with an explicit expected timezone and matches the full
displayed timestamp. The supplied excerpt included only Playwright results.

To verify the assertion change across all six HR/Admin browser tests on the
VPS, use the following command before the broader three-layer run.

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

**Second VPS handoff passed on 19 November 2026.** All 6 Playwright tests
passed in 1.7 minutes, with 0 failures and 0 skips. Coverage included renewal
in UTC, Dubai, and New York, New York summer and winter offsets, dashboard
refresh across UAE midnight and on tab return, and role-specific actions.
The run selected Playwright only. Storage cleanup passed with 0 journaled
objects deleted, the runner dropped `ams_e2e_20261119090405`, and exit status
was `0`. The handoff targeted `863bb9b`.

VPS evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.keFMoO`.

**3. Broader maintained regression**

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='' E2E_SPECS='' E2E_PROFILE=default \
bash tests/regression/run-vps-isolated-tests.sh
```

**Final VPS regression passed on 19 November 2026.** Go reported 200 passed,
0 failed and 0 skipped. Newman passed. All 12 Playwright tests passed in
4.5 minutes, covering 6 HR/Admin journeys, 4 generated-certificate journeys
and 2 whole-app journeys. All three planned VPS handoffs are complete.

The runner deleted 75 journaled storage objects, dropped the isolated database
`ams_e2e_20261119091040`, and exited with status `0`. The VPS evidence
directory is `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.YTs6Tv`,
including the certificate request timings in `certificate-latency-summary.json`.

## Consolidated HR/Admin compliance chart

Run the complete HR/Admin command in step 2 against the chart revision, then
the default regression in step 3. The suite covers all three counts, the UAE
date cutoff, exclusions, renewal updates, the full-width and split layouts,
background and keyboard reset, and the mobile layout. Inspect the
`vehicle-dashboard` attachments in the Playwright report for the split and
stacked layouts. The existing isolated runner needs no changes.

**Focused VPS gate passed on 20 November 2026.** Go reported 200 passed,
0 failed and 0 skipped. The HR/Admin Newman collection passed. All 6
Playwright tests passed in 1.8 minutes. The runner deleted 24 journaled
storage objects, dropped the isolated database `ams_e2e_20261120063531`,
and exited with status `0`. This handoff targeted `hr-db` at `d0d6cbb`.
VPS evidence is in
`/home/pms/ams-testing/asset-management-system/.vps-test-run/run.JGNUE0`.

**Broader VPS gate passed on 20 November 2026.** Go reported 200 passed,
0 failed and 0 skipped. Newman passed. All 12 Playwright tests passed in
4.8 minutes, covering HR/Admin, generated renewals, and whole-app routing.
The runner deleted 75 journaled storage objects, dropped the isolated database
`ams_e2e_20261120064234`, and exited with status `0`. VPS evidence is in
`/home/pms/ams-testing/asset-management-system/.vps-test-run/run.ADYcpQ`.
The run also saved certificate request timings in `certificate-latency-summary.json`.

The overview query reuses the view installed by migration 55. After the VPS
regression passes, deploy the backend and frontend together with `ams deploy`
using the updated deployment Makefile on `hr-db`. In the production overview,
compare the chart's red counts with the photo panels, open a group, and clear
the selection to verify the full-width view.

## HR/Admin archive and permanent deletion

Run the focused HR/Admin three-layer command in step 2, then the default
regression in step 3. The isolated runner applies migration 56 before the
suites run. Go covers Persons, Vehicles, Companies and Compliance Records,
including active-link archive conflicts, archived-link deletion conflicts,
role and reason checks, version removal and the deletion audit. Newman
checks the same lifecycle rules and verifies that a shared managed file is
downloadable until the final version reference is removed and River purges
the storage object. Playwright covers both blocking messages, cancellation
and permanent deletion of a compliance record followed by its company.

**First VPS browser run.** Five HR/Admin Playwright tests passed. The admin
journey confirmed that an active linked record blocks company archiving, then
timed out looking for a Cancel button. The archive dialog calls this action
**Keep company**. The corrected locator verifies the dialog closes before
continuing the archive and deletion flow. The test also closes primary
navigation after resizing to mobile so it can reach the archived company
row. All six corrected tests passed locally in 1.5 minutes against fresh
PostgreSQL with migration 56 applied. The supplied VPS log ends at the HTML
report and does not include cleanup results or an evidence directory.

Repeat the focused browser gate against the corrected spec before running
the default regression in step 3.

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

**Focused VPS browser rerun passed on 20 November 2026.** All 6 HR/Admin
Playwright tests passed in 2.0 minutes at the `a65216f` handoff. Go and
Newman were outside this rerun. Storage cleanup passed with 0 journaled
objects deleted, the runner dropped `ams_e2e_20261120075150`, and the exit
status was `0`. Evidence is in
`/home/pms/ams-testing/asset-management-system/.vps-test-run/run.2robg2`.

**Broader VPS gate passed on 20 November 2026.** Go reported 201 passed,
0 failed and 0 skipped. Newman passed, including the HR/Admin shared-upload
retention and final purge checks. All 12 Playwright tests passed in 5.0 minutes.
The runner deleted 75 journaled storage objects, dropped the isolated database
`ams_e2e_20261120075655`, and exited with status `0`. VPS evidence is in
`/home/pms/ams-testing/asset-management-system/.vps-test-run/run.eix7Vf`,
including certificate timings in `certificate-latency-summary.json`.

Deploy the backend and frontend together using the migration-first
`ams deploy` on `hr-db`. Migration 56 adds the deletion audit and upload
ownership tables. Uploaded files registered to HR/Admin are eligible for
queued cleanup after the last reference is deleted. Historical attachment
keys lack upload ownership and are retained in storage. River records
cleanup attempts under the `hr_admin_documents` queue.

## Result report and completion gate

After each feature step, record:

- Tested branch/commit and uncommitted diff, host, and relevant tool versions.
- Exact commands/flags and selected Go tests, Newman collections, and Playwright specs.
- The dedicated feature test files and runner changes, or the reason no runner change was necessary.
- Pass/fail/skip counts by layer, unrelated baseline failures, and blockers.
- Roles/workflows covered, PDF checks, and coverage gaps.
- Disposable database identity and test storage, without credentials.
- Failure evidence and cleanup status for processes, database, objects, and generated artifacts.

For a full three-layer run, verify the stages and completion/cleanup messages:

```text
Creating isolated PostgreSQL database: ams_e2e_...
Applying migrations to isolated database
Running Go regression tests against isolated database
Running Newman API regression collections
Running Playwright E2E specs against isolated stack
All isolated VPS tests passed.
Dropping isolated database: ams_e2e_...
```

The success line alone does not prove all feature paths ran. Verify selections/counts/skips and cleanup. With `KEEP_DB=1`, document retention and later cleanup. Disabled notification delivery does not verify live SMTP/ClickUp; integration-specific checks need a separately scoped test setup.

## Generated-certificate feature-step coverage and evidence

The focused Go file `ams-server/generated_renewal_certificates_integration_test.go`, Newman collection `api/generated-renewal-certificates.postman_collection.json`, and Playwright spec `e2e/generated-renewal-certificates.spec.ts` verify the existing external renewal workflow, own ADMIN signing profiles, and SUPER_ADMIN signer management/eligibility. They contain implemented checks, not placeholders for future generated endpoints. All are included in the maintained broader run. The baseline preserves historical documents, checks automatic validity dates, and downloads persisted R2 document bytes after reload.

Step 1 passed on the user's Fedora VPS on 3 October 2026: run.BQqdIV recorded 106 Go passes, no failures/skips, Newman passed, and 6 journaled objects deleted; the spec-loading fix was verified by run.BfIKDk with all 5 Playwright tests passed, 1 journaled object deleted, and the disposable database dropped. The second run selected Playwright only. Newman request/assertion totals from the first run were not supplied.

Step 2 added 47 signing-profile requests to the collection (73 requests total), a second real-stack Playwright test, image-normalization tests in `ams-server/certificateissuance/signature_image_test.go`, and scoped storage/read tests in `ams-server/utils/object_storage_test.go`. Coverage includes organization persistence, account-derived identity, private owner-only image access, PNG/JPEG normalization, retained earlier images, oversized/invalid images, ownership/category bypasses, role/status changes, controlled storage/publication failures, and overlapping uploads. Playwright also checks the Account form at 320, 768, 1024, and 1440 pixels. Step 2 is complete across the two runs recorded below.

Step 3 adds four dedicated Go integration tests, 121 API requests (194 total), and a third real-stack browser test. They cover super-admin-managed competent-person signatures; private immutable PNG/JPEG replacements; ordinary-admin category assignment, clearing, and preservation of the saved image; direct role/field bypasses; only-own ADMIN selection versus eligible SUPER_ADMIN competent-person lists; restricted/unrestricted certificate categories; inactive people/categories/accounts and unsigned profiles; changed eligibility after selection; and overlapping uploads or management permission revoked during storage. Browser checks include the Administration forms and generated signer panel at the four maintained viewport widths. PDF preview and issuance are later slices and are not claimed as covered here. Step 3 passed its live gate across the recorded Go/Newman and browser correction runs below.

The first Step 3 run, run.XDW6be, recorded Go 123 passed, 1 failed, 0 skipped; Newman/Playwright were not run. Storage cleanup deleted 8 journaled objects and database cleanup dropped `ams_e2e_20261003182348`, with exit 1. The failing eligibility test tried to remove certificate category rules through PATCH, which does not accept that field. The dedicated suites now create restricted/unrestricted certificates through POST, verify persisted rules, and check that a signer allowed on one certificate cannot bypass another's restrictions. Newman setup also creates its competency category before its restricted certificate.

The corrected run.U0sx6o recorded 124 Go passes, no failures/skips, and Newman passed (request/assertion totals not supplied). Playwright recorded 2 passes and 1 failure in 32 seconds: the SUPER_ADMIN dropdown label matched its trigger button and two internal elements. Storage cleanup deleted 23 journaled objects, database `ams_e2e_20261003191549` was dropped, and exit status was 1. The dedicated Playwright spec now restricts every affected dropdown label to the button role. This changes test targeting only; Go/Newman and shared regression files need no changes. After reviewing, committing, pushing, and updating the VPS checkout, rerun Playwright as `ams_test_runner`:

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/generated-renewal-certificates.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

The subsequent browser-only result had 2 passes and 1 failure in 2.5 minutes. The SUPER_ADMIN test exhausted its 120-second budget and its finally-block DELETE replaced the stalled-action error. The supplied snapshot remained on the certificate page immediately after deactivation checks. Source inspection found a Sign out button lookup there, but the sidebar uses a menuitem inside a closed menu; the visible button is on Account. The spec now navigates to Account, verifies its heading, and uses its visible Sign out button with a 10-second click bound. Cleanup DELETEs have 5-second request bounds; all registered fixture deletions are attempted, and cleanup errors are annotated when there is an original failure rather than replacing it. Cleanup failure still fails an otherwise successful test. Runner/HTML hosting defaults, application behavior, Go/Newman, and shared regression files remain unchanged for this correction. The user did not supply a run ID or final cleanup summary for this latest result; no cleanup pass is inferred.

The user then returned run.PMeaRd: all 3 focused Playwright tests passed in 56.7 seconds (baseline 7.1s, SUPER_ADMIN management/eligibility 32.2s, own-ADMIN profile 14.5s). Storage cleanup deleted 9 journaled objects, database `ams_e2e_20261003200133` was dropped, and exit status was 0. Go/Newman were intentionally not run for this browser-only correction. Together with run.U0sx6o's 124 Go passes (0 failed/skipped) and Newman pass, this completes the Step 3 gate and permits Step 4 PDF preview work. Evidence was received on 4 October 2026; the run/database identifier carries the VPS timestamp from 3 October. Static checks are not counted as live passes.

Use the configured test OS account rather than running the script as root. On the current Fedora VPS the PostgreSQL role `ams_test_runner` uses Unix-socket peer authentication and requires the matching OS account. The test checkout is `/home/pms/ams-testing/asset-management-system`; synchronizing Git changes as `pms` and running the script as `ams_test_runner` are separate operations.

```bash
# Review, commit, and push the local certgen changes yourself, then update the VPS test checkout.
# Run this in an ams_test_runner shell after that update.
cd /home/pms/ams-testing/asset-management-system
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/generated-renewal-certificates.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/generated-renewal-certificates.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

Existing default collection/spec registration and Go discovery include the added cases; committed PNG/JPEG fixtures and the generated oversize certificate fixture supply uploads; signature writes use the established scoped journal. The shared Go reset includes `competent_person_signing_profiles`. Shared API smoke and whole-app specs need no changes because the focused suites exercise the new behavior and existing routes remain compatible. Earlier signature objects remain readable until run cleanup, even if database rows are reset or source users are deleted. At the user's request after run.U0sx6o, automatic failure-report hosting is restored: the runner explicitly sets `PLAYWRIGHT_HTML_OPEN=on-failure`, and the config also uses `open: "on-failure"` for direct runs. The CLI reporter selection overrides config HTML options, so both are aligned. A failed run hosts its report on localhost:9323 for inspection through your existing VPS port forwarding. Press Ctrl+C after inspection to stop report hosting and allow runner cleanup; exit 130 can reflect this interruption. Successful runs finish normally. Reports remain saved in the run directory for later viewing as the test account.

The user returned Step 2 evidence from run.Gl9Onp: Go 120 passed, 0 failed, 0 skipped; Newman passed (individual totals not supplied); Playwright baseline passed and the signing-profile test failed at the first narrow-viewport visibility check. Storage cleanup deleted 12 journaled objects and database cleanup dropped `ams_e2e_20261003162429`. Exit status 130 reflects Ctrl+C used to stop automatic HTML report serving. The spec now closes the responsive navigation drawer before checking visible Account controls and overflow. The user then returned run.3JTPvP: both focused Playwright tests passed in 23.1 seconds, Go/Newman intentionally not rerun, 3 journaled objects deleted, database `ams_e2e_20261003165719` dropped, and exit 0. This completes Step 2 and permits preparation of Step 3. The user requires future work to remain uncommitted and unpushed for review; Codex supplies a suggested commit message and does not synchronize unreviewed changes to the VPS.

The exit summary reports each layer and database/storage cleanup separately. Go JSON events and `go-summary.txt` expose passed/failed/skipped cases, including named skips. Newman CLI summaries are retained per collection; `--bail failure` stops at the first failed prerequisite/assertion. Playwright retains list/HTML/JSON results plus its configured failure traces/screenshots. Share `summary.txt`, `go-summary.txt`, Newman totals, Playwright totals, and the first failure/trace. Do not send `cleanup.env`: it contains the isolated database connection string. Reports/traces can include session data; inspect before sharing.

Only recorded keys under the run prefix are deleted. Cleanup validates the entire journal before any deletion and never lists or purges the bucket. The journal survives database resets and failed/uncertain uploads, and remains available for repeated cleanup. `KEEP_DB=1` retains database metadata but still cleans test storage. A forced kill or host outage cannot run an EXIT trap; use the retained journal for cleanup retry:

```bash
# Replace the example with the exact absolute run directory printed by the runner.
run_dir=/absolute/path/to/asset-management-system/.vps-test-run/run.EXAMPLE
set -a
source "$run_dir/cleanup.env"
set +a
(cd ams-server && "$run_dir/test-storage-cleanup")
```

New storage paths introduced by later slices must journal their test-owned objects through the same scoped storage boundary before uploading. Do not infer ownership from current database rows or delete objects outside that journal.


## Step 4: stateless generated examination PDF preview

The original Step 4 template passed its automated VPS gate in run.xlboab and Codex visual review of the supplied PDFs. The user subsequently requested a smaller logo-to-header-line gap and then proportional upward movement of the title and body. Template v3 passed the focused VPS gate and the user approved the updated layout; Step 4 is complete. It adds synchronous gopdf previews to the generated signer panel: automatic equipment/component/test/IMCA/signing details, dates/validity, optional remarks and measurements, and a PMS-CE number ending XX. This is a preview-only slice; approval/number allocation and final publication follow in Step 5. Existing external upload behavior remains available.

The first VPS run, run.rftUWC, reported 145 Go passes, 1 failure, and no skips; Newman and Playwright did not run. Cleanup deleted 9 journaled storage objects and dropped ams_e2e_20261003212143; exit status was 1. TestGeneratedRenewalPreviewHTTPPDFTokenAndRoleBoundaries failed during fixture creation because VIEWER was inserted as users.role. VIEWER is a product_access role; the fixture now uses a valid USER, grants HR_ADMIN VIEWER access, and asserts both preview endpoints still reject that account with 403. Runtime authorization and the schema are unchanged. The next run below passed the corrected Go fixture.

The next VPS run, run.SROvan, passed all 146 Go tests with no failures/skips. Newman stopped at request 175 (Prepare stateless competent person PDF preview), returning 500; Playwright did not run. Cleanup deleted 19 journaled objects and dropped ams_e2e_20261003213257; exit 1. The retained API log reported "16-bit depth not supported": JPEG decoding followed by direct PNG encoding preserved a color model that generated 16-bit PNGs. Upload normalization now explicitly produces 8-bit PNGs; existing 16-bit signature versions convert only in rendering memory after stored-byte integrity verification, with no R2 overwrite or new version. Current compatible PNGs avoid re-encoding during rendering. Dimensions, bounded decoding, and alpha are preserved. Go adds bit-depth/legacy/transparency/bounds coverage and uses JPEGs in the real preview HTTP test; Newman and Playwright assert saved JPEG replacements are 8-bit for both account and competent-person profiles before PDF creation. Collection/browser counts stay 234 requests and 3 journeys. No runner or shared regression-file changes are needed for this correction. The corrected live three-layer gate and PDF visual review are pending; rerun the command below after reviewing and publishing the changes yourself.

Static verification of the bit-depth correction passed: backend build, compile-only package/integration test binaries, Go vet, strict focused Playwright spec typechecking and discovery of 3 tests, collection SDK/JSON validation and syntax checks of all 237 embedded scripts, Bash runner syntax, and diff whitespace. Test bodies, PDF rendering, R2 operations, and live suites remain user-run.

Latest user-run evidence, received 4 October 2026: run.xlboab passed 148 Go tests with 0 failures and 0 skips; Newman passed; Playwright passed. Cleanup deleted 28 journaled storage objects and dropped ams_e2e_20261003215237; exit status 0. This verifies the role-fixture and signature bit-depth corrections across the selected automated layers. Detailed Newman/Playwright counts and timings were not included in the returned summary. No automated rerun is needed solely to record this result. On 4 October 2026, Codex visually reviewed every page of the ordinary/long PDFs supplied by the user and verified the approved layout. The original rendering was verified, then the user requested the header-line spacing refinement described below. At that gate Step 5 had not started; its current delivery status follows below.

The signed snapshot token lasts 30 minutes and is bound to the issuing account and certificate with a preview-specific purpose, issuer, audience, algorithm, and derived key separate from authentication. Current source content, certificate version, signer eligibility, and signature are checked on validation; stale review returns 409 and expiry 410. Preparing, validating, editing, canceling, reloading, or navigating away creates no DB/R2 draft, renewal, history row, or number reservation. Preview/token/PDF Blob URL remain only in the mounted component's memory; discard revokes the URL and cancels pending responses. Expiry retains typed form details for a new preview.

Header refinement requested 4 October 2026 after reviewing the actual PDFs: place the header line 10 points below the logo instead of approximately 34, on every page; retain logo size/top position and title/body/footer positions. TemplateVersion is now pms-examination-a4-v2. Signed v1 previews are rejected and must be refreshed so a later issued document cannot silently use a different layout from its reviewed preview. Go covers both cryptographic and HTTP rejection of a genuine old-template token; Newman and Playwright assert v2 snapshots for fresh previews. Existing PDF pagination/Unicode/signature cases remain applicable. The runner, shared Go setup, API smoke, and whole-app specs need no changes because fixtures, routes, and cleanup remain compatible. Counts remain 234 Newman requests and 3 browser journeys. Rerun the focused three-layer command below and review the new ordinary/long PDF attachments. The old run.xlboab pass does not verify this refinement.

Header-refinement static checks passed: backend build, compile-only package/integration test binaries, strict focused-spec typechecking, discovery of 3 browser tests, JSON/collection SDK validation and syntax checks of 237 scripts, Bash runner syntax, and diff whitespace. No live suites or gopdf generation were executed by Codex.

Follow-up layout refinement, 4 October 2026: the user supplied examination-preview1.pdf (1 A4 page) and examination-preview-long1.pdf (3 A4 pages), confirming the header-line fix but noting the title and body still needed to move up. Read-only Poppler/pdfplumber inspection confirmed a 10-point logo-to-line gap but the title remained at its old fixed position. Template pms-examination-a4-v3 now places the title relative to the line (+16 points), number relative to the title (+32), and body relative to the number (+27 plus wrapped-number lines), moving the content upward about 24.3 points/8.6 mm on every page while preserving its internal spacing. The footer stays at the bottom, and the signer-fit limit uses the actual body start. Go rejects genuine signed v1/v2 previews; Newman/Playwright check fresh v3 snapshots. All existing PDF pagination, signature, and Unicode cases remain applicable. No runner/shared-suite changes are needed; 234 Newman requests and 3 browser journeys remain registered. No new automated summary/run ID was supplied with the v2 PDFs. Latest user-run evidence, received 4 October 2026: run.x5jllI passed 150 Go tests with 0 failures and 0 skips; Newman passed; Playwright passed. Storage cleanup deleted 28 journaled objects and database cleanup dropped ams_e2e_20261004090226; exit status 0. The user confirmed the updated PDF layout is satisfactory. This completes Step 4, including template pms-examination-a4-v3 automated verification and user layout approval. Detailed Newman/Playwright counts and timings were not supplied. That completed gate authorized Step 5; its current delivery status follows below. No additional suite run is required solely to record this evidence. Changes remain uncommitted and unpushed for the user to review. The command below remains available for future focused reruns.

Proportional-layout static checks passed: backend build, compile-only package/integration test binaries, strict focused-spec typechecking, discovery of 3 browser tests, JSON/collection SDK validation and syntax checks of 237 scripts, Bash runner syntax, and diff whitespace. The user subsequently verified the live suites and approved the v3 layout in run.x5jllI; Codex did not execute live suites.

Dedicated coverage:

- ams-server/generated_renewal_certificates_integration_test.go adds two preview integration tests covering source/race/eligibility changes, no DB or storage writes, injected renderer/read failures, real private signature retrieval, HTTP PDF output, auth/role/account/certificate/expiry boundaries, invalid dates/text, ordinary-admin identity, and non-expiring tests.
- ams-server/certificateissuance/preview_test.go covers cryptographic token validation and auth-token isolation, calendar/number formatting, Unicode maps, transparency, ordinary and long pagination, missing glyphs, and cancellation.
- api/generated-renewal-certificates.postman_collection.json now contains 234 requests, including 40 added preview/security/no-side-effect/non-expiring checks. Real expired server-signed tokens are exercised by Go's HTTP test; Newman does not receive the signing secret.
- e2e/generated-renewal-certificates.spec.ts still contains 3 maintained real-stack journeys, expanded with SUPER_ADMIN and own-ADMIN preview creation, PDF bytes/attachments, dates, editing, refresh/cancel/revoke, reload, browser-clock expiry, responsive widths, long pagination, unchanged current certificate/history, and invalid form controls. Clock acceleration checks UI expiry separately from Go's server-side expiry checks.

The runner adds AMS_CERTIFICATE_PREVIEW_EVIDENCE_DIR for Go to save ordinary/long PDF examples under the private run directory. Registration, signature storage journal cleanup, and automatic on-failure HTML report hosting already cover this step. No additional migration or server/font runtime is needed; assets are embedded and gopdf is pinned to v0.38.1. SQLC was regenerated for the joined preview-source query. Shared integration_regression_test.go, system-api-smoke.postman_collection.json, and whole-app-regression.spec.ts need no changes: their existing contracts remain compatible and the dedicated files cover this new behavior.

After reviewing, committing, and pushing locally yourself, update the exact certgen change in the VPS test checkout. Run as ams_test_runner:

```bash
cd /home/pms/ams-testing/asset-management-system
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/generated-renewal-certificates.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/generated-renewal-certificates.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

Expected collection requests: 234; browser tests: 3. Return Go pass/fail/skip counts, Newman counts, browser results, cleanup, run ID, and PDF feedback. Storage-dependent skips do not satisfy the gate. After a failed browser run, inspect the hosted report and press Ctrl+C to allow cleanup. To inspect a successful run's PDF attachments, use the retained report as the test account:

```bash
cd /home/pms/ams-testing/asset-management-system/ams-frontend-cloudscape
# Replace run.YOUR_RUN_ID with the directory printed by the runner.
npx playwright show-report /home/pms/ams-testing/asset-management-system/.vps-test-run/run.YOUR_RUN_ID/playwright-report
```

The Go examples are retained in that run directory as pdf-previews/examination-preview.pdf and pdf-previews/examination-preview-long.pdf. Playwright attaches ordinary/long examples to its HTML report. Inspect the actual gopdf output: small upper-left logo; centered CERTIFICATE OF EXAMINATION below the header; complete PMS-CE number ending XX; correct equipment/component/serial/location/validity; test description and IMCA references; no printed equipment/component ID, manufacturer/model, issuing authority, or signer category; optional section omission/line breaks; issue date repeated beside the signer; proportional transparent signature; company/website/page footer; readable Unicode; and long-text continuation without clipping, with the signer block kept together. Ordinary short content should fit one A4 page. The bundled Noto Sans supports Latin, Greek, and Cyrillic; missing glyphs cause an explicit error. Additional scripts require deliberate font/shaping support and are not claimed as covered.

Local frontend/backend builds, compile-only Go test checks, strict Playwright spec typechecking, discovery of 3 tests, collection/embedded-script syntax validation, Bash syntax, and diff whitespace checks passed. Codex has not executed live suites, services, gopdf certificate generation, or R2 calls; the automated live passes come from the user's run.xlboab and run.x5jllI evidence above. Codex leaves evidence-documentation updates uncommitted and unpushed. The supplied v1 ordinary/long PDFs were visually inspected against the approved layout, and the user then requested the header-line spacing refinement. Template v3 automated verification and user layout approval passed in run.x5jllI; no latency measurement is inferred from automated success.

## Step 5: approved generated issuance

Prepared on 4 October 2026 on certgen. **Step 5 is verified** across the first run's 161 Go passes, run.fTsdAI's Newman/Playwright passes, and Codex's review of all six supplied PDF attachments on 4 October. The earlier run.x5jllI verifies Step 4 only. Codex leaves its changes uncommitted and unpushed for the user's review. Approval confirmation now reserves one component/issue-date sequence and immutable snapshot, synchronously renders/stores/verifies the PDF, then atomically publishes the current certificate's file, dates, and status. The final number uses PMS-CE-yymmdd-componentDisplayID-initials-nn, padded to at least two sequence digits. Certificate detail adds paginated issuance history and private links to completed documents. No PDF layout change is included.

Duplicate confirmation returns the same approval/number. Concurrent processing returns saved status; the UI checks it without creating another approval. Failed work keeps its number and preserves the current certificate. An existing approval can resume using its original signed identity after preview expiry, but an expired, previously unapproved preview cannot reserve a number. Stored-document retries reuse verified bytes at the stable key; conditional object creation prevents overwrite. A certificate update version fence and issuer permission recheck protect publication against stale work and role changes.

Implementation-specific coverage:

- ams-server/generated_renewal_certificates_integration_test.go adds eight Step 5 top-level tests with additional permission-change subcases: duplicate approval and concurrent component/date allocation; stale/expired approval; render/read/write/lost-ack/publication failures; atomic rollback and update fencing; stored integrity and processing leases; strict HTTP/role/certificate boundaries; real R2 PDF retrieval and conditional-write protection; immutable history and old signature versions; and non-expiring issuance. certificateissuance/preview_test.go covers persisted-approval token identity validation.
- api/generated-renewal-certificates.postman_collection.json now has **270 requests**, including 36 added issuance/history requests. They exercise SUPER_ADMIN and own-ADMIN final approval, duplicate responses, unauthorized/input/token/certificate boundaries, exact reviewed snapshots, current dates/file, real PDF bytes and hashes, saved history, signer replacement, later issuance, and no-expiry publication.
- e2e/generated-renewal-certificates.spec.ts still has **3 journeys**. The managed-signers journey now verifies confirmation cancellation, both admin types issuing and fetching final PDFs, current dates/history, mobile widths, opening the document from the UI, persisted history after reload, and old-document preservation after signature replacement. Its complete journey timeout is 180 seconds; action assertion timeouts were not increased. Browser clock acceleration is reset before real approval.
- Shared integration_regression_test.go resets certificate_issuances and certificate_number_counters. system-api-smoke.postman_collection.json and whole-app-regression.spec.ts need no change because their contracts remain compatible and focused files cover the added behavior.

Migration 000052 adds approvals/counters, immutable content constraints, processing leases, and the certificate renewal_version trigger. SQLC was regenerated. The runner needs no change: it already applies new migrations, discovers Go tests, registers these feature files, journals scoped R2 keys, retains evidence, automatically hosts a failed Playwright report, and cleans up storage/database/processes. Use the existing bucket/configuration. Recovery-by-ID/abandonment controls belong to Step 7; combined external/Legacy history belongs to Step 6.

Static checks passed: Go formatting/build, compile-only main/package tests, vet; frontend production build/typechecking and focused lint; strict feature-spec typechecking and discovery of three Playwright tests; collection JSON/SDK validation and syntax checks of 273 embedded scripts; Bash runner syntax and diff whitespace. These do not count as live test passes, PDF rendering, R2 verification, or latency measurements.

After reviewing, committing and pushing yourself, synchronize that exact certgen revision to the Fedora checkout. Run as ams_test_runner with the existing isolated database credentials:

```bash
cd /home/pms/ams-testing/asset-management-system
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 NEWMAN_COLLECTIONS='tests/regression/api/generated-renewal-certificates.postman_collection.json' E2E_SPECS='../tests/regression/e2e/generated-renewal-certificates.spec.ts' bash tests/regression/run-vps-isolated-tests.sh
```

Expected focused requests: **270**. Expected browser journeys: **3**. Return Go pass/fail/skip counts, Newman/Playwright summaries, cleanup, exit status, run ID, and PDF feedback. A storage-backed skip does not satisfy this gate. On browser failure the report should host automatically; inspect it, then press Ctrl+C to finish cleanup.

The Go test retains pdf-previews/approved-examination-preview.pdf and pdf-previews/issued-examination.pdf under the printed run directory. Playwright report attachments include approved-own-examination-preview.pdf / issued-own-examination.pdf and approved-competent-examination-preview.pdf / issued-competent-examination.pdf, alongside the earlier ordinary/long examples. View a successful report as ams_test_runner using the installed project binary; replace run.YOUR_RUN_ID:

```bash
/home/pms/ams-testing/asset-management-system/ams-frontend-cloudscape/node_modules/.bin/playwright show-report /home/pms/ams-testing/asset-management-system/.vps-test-run/run.YOUR_RUN_ID/playwright-report --host 127.0.0.1 --port 9323
```

Compare preview/final pairs. The intended content difference is XX becoming the allocated sequence; the approved v3 layout, signer/signature, dates/validity, equipment/component/test/IMCA details and optional text must remain consistent. Verify the current certificate changes only after completion and the older PDF remains available after another issuance or signature edit. No Step 6 work should begin until all selected layers, cleanup and PDF feedback pass.

Suggested commit message: feat(certificates): approve and publish generated renewals.

### Step 5 first VPS gate and anonymous-request correction

User results received 4 October 2026: **161 Go passes, 0 failures, 0 skips**. Newman stopped at request 228 with one failed assertion: Anonymous cannot approve another account review expected 401 but received 403. Playwright did not run. Storage cleanup deleted 24 journaled objects; database ams_e2e_20261004100656 was dropped; exit status 1. No run directory identifier was supplied.

The three new anonymous approval/history/document cases used noauth without disabling cookies. Newman can therefore send a cookie from a preceding login; the server correctly reads it as authentication. Each now sets protocolProfileBehavior.disableCookies=true, matching the existing anonymous cases, and keeps its strict 401 assertion. Local JSON/SDK and script-syntax checks plus a structural check of all anonymous requests verify the fixture correction; live confirmation remains pending. The collection still contains 270 requests. This changes the Newman fixture only; dedicated Go and Playwright files and shared regression suites need no changes. The runner remains compatible and automatic failed-report hosting stays enabled.

After reviewing and synchronizing this correction, rerun the two unverified layers as ams_test_runner. The successful Go result can be retained because backend and Go test sources are unchanged:

```bash
cd /home/pms/ams-testing/asset-management-system
RUN_GO_REGRESSION=0 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 NEWMAN_COLLECTIONS='tests/regression/api/generated-renewal-certificates.postman_collection.json' E2E_SPECS='../tests/regression/e2e/generated-renewal-certificates.spec.ts' bash tests/regression/run-vps-isolated-tests.sh
```

Return the Newman/Playwright summaries, cleanup, exit status and run ID, plus feedback on the preview/final PDF pairs. Step 5 remains incomplete until these checks pass. Suggested correction commit: test(certificates): isolate anonymous issuance requests from login cookies.

### Step 5 automated gate passed — PDF review pending

Follow-up user evidence received 4 October 2026: **run.fTsdAI passed Newman and Playwright**. Go was intentionally not run because only the Newman fixture changed; retain the earlier **161 Go passes, 0 failures/skips**. Storage cleanup deleted 25 journaled objects; database ams_e2e_20261004103418 was dropped; exit status 0. The combined results satisfy all three automated layers and confirm the anonymous-request correction. Detailed Newman/Playwright counts and timings were not included in the supplied summary. Codex did not execute live suites. No additional run is required solely to record this evidence; remaining Step 5 work is preview/final PDF feedback. Step 6 has not started.

Inspect this successful run's report as ams_test_runner:

```bash
/home/pms/ams-testing/asset-management-system/ams-frontend-cloudscape/node_modules/.bin/playwright show-report /home/pms/ams-testing/asset-management-system/.vps-test-run/run.fTsdAI/playwright-report --host 127.0.0.1 --port 9323
```

The Playwright report contains both own-ADMIN and competent-person preview/final PDF pairs. Check the allocated sequence replacing XX and consistent approved content/signatures/layout. Go did not run in run.fTsdAI, so Go-generated PDF examples belong to the earlier run directory rather than this one.

### Step 5 PDF review completed

On 4 October 2026 the user supplied approved-own-examination-preview.pdf, issued-own-examination.pdf, approved-competent-examination-preview.pdf, issued-competent-examination.pdf, examination-preview.pdf and examination-preview-long.pdf from run.fTsdAI. Codex used read-only Poppler rendering and text/image extraction, visually inspecting all eight pages. Both preview/final pairs match except their document-number line: PMS-CE-261004-002-MS1-XX becomes -01 for own ADMIN and -02 for the competent person. Pixel differences are confined to that line, and embedded logo/signature streams and positions are identical within each pair. Signer identity, dates/validity, automatic details, optional text, Unicode and footer remain consistent.

All short documents fit one A4 page. The long preview preserves all 60 observation lines across three A4 pages, with correct page numbering and the signer block together on page 3. No clipping or overlap was observed. One non-blocking cosmetic detail carried from the approved template remains: page 3 repeats REMARKS (continued) without further remarks, followed by measurements and signer details. No renderer/PDF/source/test changes were made or live suites rerun. Combined with the documented automated evidence, this verifies Step 5; Step 6 is ready but not started. Documentation updates remain uncommitted and unpushed for the user.

## Atomic external renewal and combined history (Step 6)

Prepared 4 October 2026 on `certgen`; **Step 6 verified across run.u2Zttq, run.6TdGBM and run.qzL6y5, including all three supplemental mocked cases**. Step 5 remains verified. Certificate detail defaults to generation and offers Upload external document. External renewal sends file, dates and eligible competent person in one request, saves immutable approval details, verifies original private R2 bytes, then atomically publishes file/dates/status and history. Both ADMIN and SUPER_ADMIN retain existing upload permissions; no saved competent-person signature is required. PDF/JPEG/PNG/WEBP up to 10 MiB are preserved without rewriting or PMS numbering. Non-expiring tests omit expiry; renewable expiry must be strictly after issue.

Migration 000053 adds original file metadata and links external audit to issuance. Combined paginated history shows generated/external/Legacy records once, opens original stored documents and reports legacy dates/signer details as unrecorded. Duplicate approval uses its original identity/object; failed, stale or permission-revoked publication preserves the current certificate. The compatibility file-only endpoint now publishes file/audit together and remains Legacy because it lacks a complete renewal snapshot. Recovery/abandonment controls remain Step 7. The approved PDF renderer/layout is unchanged.

Dedicated coverage: `ams-server/generated_renewal_certificates_integration_test.go` adds five top-level tests plus fault subcases for storage/rollback/integrity/concurrency, input and exact size boundaries, all four formats, private R2 access, non-expiring publication, role gates and combined historical snapshots/bytes. `tests/regression/api/generated-renewal-certificates.postman_collection.json` now has **335 requests** (65 new external/history requests) and **338 embedded scripts**. `tests/regression/e2e/generated-renewal-certificates.spec.ts` retains **three real-stack journeys**, expanded for the generated/upload chooser, one-request renewal with no date PATCH, legacy/history popup access, original bytes, unsigned competent-person Admin upload, non-expiring certificates and widths 320/768/1024/1440. Three existing CertificateDetailPage cases and contracts in `refactored-pages-mocked.spec.ts` are also updated.

Passed static checks: SQLC, Go formatting/build/vet and compile-only integration binary; frontend typecheck/build/focused lint; strict feature-spec typecheck/discovery; collection JSON/SDK validity and script syntax; Bash syntax and diff whitespace. These static checks do not execute test bodies/services, render certificates or call R2; user-run VPS outcomes are recorded below. Shared Go reset, system API smoke and whole-app navigation files were reviewed and need no edits: no new tables require reset, existing routes remain compatible, and dedicated tests cover the added behavior. The isolated runner needs no change: suite/migration discovery, oversized fixture generation, scoped storage journaling/cleanup and automatic failed-report hosting already cover this step. The new WEBP fixture is a test input.

Review, commit and push yourself, then synchronize that exact `certgen` revision to Fedora. Run as `ams_test_runner`:

```bash
cd /home/pms/ams-testing/asset-management-system
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 NEWMAN_COLLECTIONS='tests/regression/api/generated-renewal-certificates.postman_collection.json' E2E_SPECS='../tests/regression/e2e/generated-renewal-certificates.spec.ts' bash tests/regression/run-vps-isolated-tests.sh
```

An additional full strict TypeScript check of the optional mocked-pages spec reports five pre-existing fixture type errors (TS2322/TS2339). The same five errors occur on HEAD; this change introduces no new diagnostics. The dedicated feature spec passes strict checking, and both specs pass Playwright discovery. The mocked runtime gate remains pending on Fedora.

Run the three changed mocked cases as a supplemental gate; the rest of that suite remains opt-in:

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 E2E_SPECS='../tests/regression/e2e/refactored-pages-mocked.spec.ts --grep CertificateDetailPage' bash tests/regression/run-vps-isolated-tests.sh
```

Return actual Go pass/fail/skip counts, Newman and Playwright summaries, cleanup, exit status and run IDs. Check generation/upload switching and history labels. On browser failure, inspect the automatically hosted report and Ctrl+C to finish cleanup. No fresh PDF layout approval is needed for this unchanged renderer. Step 7 waits for successful Step 6 verification. Suggested commit: `feat(certificates): renew external documents atomically and unify history`.

### Step 6 first VPS result and PDF popup assertion correction

Evidence received 4 October 2026 from run.u2Zttq: **170 Go passes, 0 failures/skips; Newman passed; Playwright 2 passed, 1 failed (1.6m)**. Generated issuance and own ADMIN signing-profile journeys passed. The external journey timed out waiting for a history PDF popup URL to leave about:blank, while the Playwright log showed navigation to the expected private R2 external object. Its earlier external document retrieval had already returned the original PDF bytes. Legacy popup, responsive checks and ordinary ADMIN non-expiring upload later in that journey were not reached; those paths are not yet verified by this run. Cleanup deleted 55 journaled objects and dropped ams_e2e_20261004145535. Exit 130 followed the user's Ctrl+C to stop the hosted report, rather than a cleanup failure. Detailed Newman counts were not supplied.

The failure is consistent with headless PDF viewer navigation, so the dedicated Playwright fixture now follows the passing generated-document journey: register a browser-context document-request listener before the history button click, match the exact expected object origin/path for each EXTERNAL and LEGACY history ID, and verify the actual requested signed URL returns status 200 and original PDF bytes. Signed query strings may differ between link requests; the object binding stays exact. The popup remains part of the interaction and is closed in finally. This corrects the assertion without depending on PDF viewer URL commitment or increasing the navigation timeout. The VPS rerun must confirm the diagnosis.

Strict feature-spec TypeScript checking, discovery of all three tests, Bash syntax and diff whitespace passed after the correction. No live suite was executed by Codex. Production behavior, dedicated Go/Newman tests, shared Go/API/whole-app baselines, optional mocked UI cases and the isolated runner need no edits for this browser-only fixture change. Automatic failed-report hosting remains enabled. Retain the successful Go/Newman evidence and rerun the focused Playwright journeys as ams_test_runner after reviewing, committing/pushing and synchronizing the correction yourself:

```bash
cd /home/pms/ams-testing/asset-management-system
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 E2E_SPECS='../tests/regression/e2e/generated-renewal-certificates.spec.ts' bash tests/regression/run-vps-isolated-tests.sh
```

Step 6 verification and the supplemental mocked gate remain pending; Step 7 has not started. Changes remain uncommitted/unpushed. Suggested commit: `test(certificates): verify history PDF requests without waiting for viewer navigation`.

### Step 6 follow-up: mobile drawer visibility and report viewer

Evidence received 4 October 2026 from run.Y6Fzpj: Go/Newman were intentionally not rerun; Playwright reported **2 passed, 1 failed (1.5m)**. Both external and Legacy PDF history popup checks now passed, confirming the previous request/byte assertion correction. The external journey reached the first responsive-width check, where the file input was present but hidden. Cloudscape's initially open navigation becomes a mobile drawer and hides the main page. The generated issuance and Account journeys already close that drawer before responsive checks; the external journey now does the same and checks the Open primary navigation button before testing file/table visibility and horizontal overflow. The later responsive widths and ordinary ADMIN non-expiring UI upload still await a passing rerun. Cleanup deleted 13 journaled objects and dropped ams_e2e_20261004151553. Exit 130 followed Ctrl+C of the hosted report; both cleanups passed.

The user also reported a blank HTML report page and supplied `Electron sandboxed_renderer.bundle.js script failed to run`. This points to the Electron-based viewer; it does not establish a Playwright report-generation fault. The runner still hosts the HTML report on failure. Verify the same saved report in a separate desktop Chrome/Edge window using the actual Forwarded Address from VS Code's Ports panel. As ams_test_runner, from the Fedora repository root, reopen this run's report with the installed CLI (no npx package download):

```bash
./ams-frontend-cloudscape/node_modules/.bin/playwright show-report .vps-test-run/run.Y6Fzpj/playwright-report --host 127.0.0.1 --port 9323
```

Keep that command running while viewing the report; after Ctrl+C the saved report remains but its server stops. Chrome/Edge runs on the Windows workstation; no browser installation or desktop session is needed on Fedora. In the remote VS Code window, open the Ports panel, forward remote port 9323, copy its Forwarded Address, and paste it into a separate Windows browser window. SSH tunnels those HTTP requests to Fedora. A remote port may map to a different local port, so use the displayed Forwarded Address. VS Code remote SSH documentation describes this port mapping: https://code.visualstudio.com/docs/remote/ssh#_forwarding-a-port-creating-ssh-tunnel. If a separate browser remains blank, collect its Console/Network errors and verify the forwarded address reaches this report before changing reporter settings. External-browser confirmation is pending; report rendering is not claimed fixed.

After the mobile fixture correction, strict feature-spec TypeScript, discovery of three tests, runner Bash syntax and diff whitespace passed. No live suites were executed by Codex. No production feature/API changes were made, so the dedicated Go/Newman files, shared Go/API/whole-app baselines and optional mocked cases need no edits. The runner was reviewed and remains unchanged, preserving report hosting, scoped cleanup and the focused spec selection. Retain 170 Go passes (0 failures/skips) and the earlier Newman pass; rerun the focused Playwright command above with RUN_GO_REGRESSION=0 and RUN_NEWMAN=0 after reviewing and syncing the fixture correction. Step 6 verification, including the supplemental mocked gate, remains pending; Step 7 has not started. No commit/push was made. Suggested commit: `test(certificates): close mobile navigation before renewal layout checks`.

### Step 6 real-stack gate passed — run.6TdGBM

Evidence received 4 October 2026: **all three focused Playwright journeys passed in 1.5m**. External renewal/history passed in 18.8s, SUPER_ADMIN/generated and own ADMIN issuance in 52.9s, and own ADMIN signing-profile management in 14.2s. This verifies both browser-only corrections, including original-byte EXTERNAL/LEGACY popup access, all responsive widths and ordinary ADMIN non-expiring upload with an unsigned competent person. Storage cleanup deleted 14 journaled objects; database ams_e2e_20261004153217 was dropped; exit status 0.

Go/Newman were intentionally not rerun after the browser-only corrections. Retain the 170 Go passes (0 failures/skips) and Newman pass from run.u2Zttq. Together, these results satisfy the Step 6 dedicated Go/Newman/real-stack Playwright gate. Detailed Newman assertion counts were not supplied. No additional rerun of those layers is needed solely to record this evidence.

The three supplemental CertificateDetailPage mocked tests changed in Step 6 still have no reported runtime result; their opt-in command remains above. Do not count them as passed. The blank Electron-based report viewer remains unconfirmed in a separate Windows browser; this successful run confirms tests/report output and cleanup, not that the earlier viewer problem is resolved. Report-hosting settings are unchanged. Step 7 has not started. This evidence update changes only documentation; dedicated/shared tests and the runner need no further edits. No live tests were executed by Codex and no commit/push was made. Suggested documentation commit: `docs(certificates): record successful step 6 browser verification`.

### Step 6 supplemental mocked fixture correction — run.XQ9SKl

Evidence received 4 October 2026: all three CertificateDetailPage mocked tests failed in run.XQ9SKl before their feature interactions because the browser repeatedly navigated to /login. The oversize and upstream-413 cases each exhausted 120 seconds; the normal renewal journey could not find its certificate heading. The attached contexts show authentication checks and brief shell rendering rather than upload failures. Go/Newman were not run. Storage cleanup deleted 0 journaled objects; database ams_e2e_20261004154509 was dropped; cleanup passed. Exit 130 followed stopping the hosted report. The user confirmed the report viewer now works; no further report-hosting change is needed and the method was not specified.

The shared mock's 2099 session expiry is incompatible with the app's logout timer. At the reported run date, the computed expiry delay exceeds the signed 32-bit setTimeout limit and converts to a negative delay, consistent with immediate logout and repeated authentication. Each mock session now expires one hour after its setup. The mock now supplies GET /v1/platform/products with active AMS ADMIN access, matching the current authentication contract. Bootstrap waits for visible primary navigation and the requested pathname instead of allowing a transient absence of Checking authentication to signal readiness; valid workspace query normalization remains permitted. Logout remains unmocked so unexpected expiry still fails the fixture checks. Browser timer reference: https://developer.mozilla.org/en-US/docs/Web/API/Window/setTimeout#maximum_delay_value.

The three certificate cases also use accessible date labels, await completed UI effects before inspecting request logs, verify the cleared file input separately from the retained historical filename, and select the renewed history row explicitly. The multipart mock preserves the uploaded filename. Oversize rejection still asserts no upload/date PATCH, the HTML 413 case still asserts friendly errors without raw proxy HTML, and successful renewal still asserts a single multipart approval with file/dates/competent person and no PATCH. These are fixture/assertion corrections; production certificate/auth code is unchanged.

Static validation: discovery lists all three supplemental tests; strict TypeScript baseline comparison reports the same five pre-existing unrelated fixture diagnostics (TS2322/TS2339) before and after, with no new diagnostics; runner Bash syntax and diff whitespace passed. No live suite was executed by Codex. Dedicated Go/Newman/real-stack feature tests and shared Go/API/whole-app baselines need no changes for this mock-only correction. The runner was reviewed and needs no edits: E2E_SPECS already selects these cases and report hosting/cleanup remain enabled. Retain the dedicated gate evidence of 170 Go passes (0 failures/skips), Newman pass and run.6TdGBM's 3 real-stack Playwright passes. The supplemental gate remains pending; Step 7 has not started.

After reviewing, committing/pushing and syncing the mock correction yourself, run as ams_test_runner from the Fedora repo root:

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 E2E_SPECS='../tests/regression/e2e/refactored-pages-mocked.spec.ts --grep CertificateDetailPage' bash tests/regression/run-vps-isolated-tests.sh
```

Changes remain uncommitted/unpushed. Suggested commit: `test(certificates): repair mocked session setup and renewal assertions`.

### Step 6 verified — supplemental run.qzL6y5 passed

Evidence received 4 October 2026: all three supplemental CertificateDetailPage mocked tests passed in **15.7s**: oversize rejection 5.2s, friendly upstream HTML 413 handling 2.8s, and route/download/atomic renewal/history flow 4.7s. This verifies the shared authentication fixture and subsequent locator/upload/history corrections. Storage cleanup deleted 0 journaled objects (these mocked cases do not write R2 objects); database ams_e2e_20261004160948 was dropped; exit status 0. Go/Newman were intentionally not rerun for this fixture-only correction.

Combined Step 6 evidence: run.u2Zttq passed **170 Go tests, 0 failures/skips**, and Newman; run.6TdGBM passed all three dedicated real-stack Playwright journeys; run.qzL6y5 passed all three changed supplemental mocked cases. **Step 6 implementation and verification are complete.** Detailed Newman assertion counts were not supplied. The user also confirmed the report viewer works. All relevant cleanup gates passed; no more Step 6 reruns are required solely to record these results.

Step 7 is ready but has not started; Steps 7 and 8 remain. This update changes only evidence/status documentation. Dedicated/shared Go/Newman/Playwright files and the runner need no edits, and no live suites were executed by Codex. Automatic failed-report hosting remains enabled. Changes remain uncommitted/unpushed. Suggested documentation commit: `docs(certificates): mark step 6 verified after VPS regression gates`.

### Step 7 recovery and abandonment — verified

Prepared 4 October 2026 on `certgen`; **Step 7 is verified across run.2zwEuQ and run.Xnlhcs**. Step 6's recorded gates remain valid. Step 8 remains and has not started; combined verification evidence is recorded below.

Certificate issuance history now offers **Retry issuance**, **Abandon approval** with explicit confirmation, and **Retry file deletion** when cleanup fails. ACTIVE ADMIN accounts manage their own approvals; SUPER_ADMIN may recover or abandon any approval. ADMIN retries of generated certificates retain the own-account signer restriction. USER, CLIENT and anonymous recovery requests are rejected. Active processing/cleanup leases prevent duplicate work; refresh history when a lease is still active. Stale approvals cannot replace a newer certificate and offer abandonment instead.

Retry uses the approved snapshot, signature version, document identity and reserved number without a preview token. Existing stored bytes are verified and reused without rendering or uploading another copy. Missing external bytes require the exact original file (digest and size verified); dates and signer edits are not accepted during recovery. Abandonment is terminal, leaves the current certificate unchanged, deletes only unissued files, and retains its audit record, number, object reference and immutable abandonment actor/time. Storage or cleanup acknowledgement failures remain recoverable. Completed/current documents, legacy upload references and historical signatures are protected. Expired writers that finish a PUT after abandonment requeue deletion; cleanup generation fencing prevents an older acknowledgement from clearing that obligation.

Migration `000054_certificate_issuance_recovery` adds cleanup failure/generation and abandonment audit fields and constraints; SQLC was regenerated. Recovery POST routes are `/certificate/:certificate_id/issuances/:issuance_id/retry`, `/abandon`, and `/cleanup`. History responses include current-user action flags. The isolated runner supplies a per-run fault secret to Newman and Playwright. Controlled render, before-write, lost-PUT-acknowledgement and deletion faults are accepted only with APP_ENV=test, a valid disposable ams_e2e_ database/storage scope and the correct secret; ordinary authorization remains enforced. Production requests cannot enable them. This adds no test routes and does not change R2 bucket configuration.

Dedicated coverage is delivered in:
- `ams-server/generated_renewal_certificates_integration_test.go`: 12 recovery cases covering rendering/storage failures, byte reuse, stale work, roles/ownership/scope, terminal idempotency, deletion/database failures, reserved-number retention, protected references, active leases and late-writer/cleanup races.
- `ams-server/controllers/generated_renewal_certificates_test.go`: isolated fault guard and history permission cases.
- `tests/regression/api/generated-renewal-certificates.postman_collection.json`: 59 recovery requests added to the self-contained collection; 394 total requests discovered statically.
- `tests/regression/e2e/generated-renewal-certificates.spec.ts`: a real-stack recovery journey added; 4 total journeys discovered. Browser fault injection continues actual HTTP requests with guarded test headers and does not mock server responses.

The runner, shared Go harness/reset, system API smoke, whole-app browser baseline and supplemental CertificateDetailPage mocked cases were reviewed. No reset change is needed because the migration extends an already reset table. Shared baselines need no edits for these additive recovery endpoints; the dedicated files cover the changed states. The feature collection/spec remain in the default broader run. The runner now passes only the guarded fault secret; automatic HTML hosting on failure and scoped storage/database cleanup remain unchanged. After a failed report has been inspected, Ctrl+C allows cleanup to run.

Static validation passed: Go build/vet, compile-only root/controller test binaries, SQLC generation, frontend TypeScript and Vite build, strict feature-spec TypeScript, Playwright discovery, Postman SDK/JSON request-body parsing and script syntax, Bash syntax and diff whitespace. **No test bodies, live stacks, Newman or Playwright executions were run by Codex.** Live migration, Go assertions, API/browser behavior and R2 cleanup require the VPS gate below. No commit, push or VPS synchronization was performed.

After reviewing, committing/pushing and updating the Fedora checkout yourself, run **as ams_test_runner from `/home/pms/ams-testing/asset-management-system`**, without sudo:

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/generated-renewal-certificates.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/generated-renewal-certificates.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

Verify all Go/Newman/Playwright gates, storage cleanup, dropped isolated database and exit 0. Return actual pass/fail/skip counts, Newman assertions, four browser results and the printed run evidence path. Inspect the recovery PDF attachment and history actions. A storage-backed skip does not satisfy the gate. There is no new PDF layout change in Step 7.

Suggested commit: `feat(certificates): add approved issuance recovery and abandonment`

### Step 7 first VPS gate — shared signer fixture correction

The user supplied run.2zwEuQ on 4 October 2026: **192 Go tests passed, 0 failed/skipped; Newman passed; Playwright passed 3 of 4 journeys**. The new saved-approval recovery journey passed (40.7s), external renewal/history passed (18.5s), and own signing-profile coverage passed (13.0s). SUPER_ADMIN signer management failed because its unrestricted-certificate assertion expected only its two newly signed fixtures, while an additional active signed competent person from the earlier recovery journey remains in the shared disposable database. Competent profiles have no delete API and remain until database cleanup; unrestricted eligibility correctly spans all active, complete, signed people across active categories.

The focused Playwright spec now captures existing unrestricted signer IDs before saving this test's signing images. It verifies all five newly created unsigned fixtures are absent at that point, then expects exactly the baseline plus its eligible and other-category signed people. Restricted-certificate and own-ADMIN assertions remain exact. This fixes the shared-state assumption without relaxing inactive/unsigned/incomplete exclusions or changing production eligibility. Run all four journeys together on rerun, so the same fixture interaction is exercised.

Static checks passed: strict feature-spec TypeScript, discovery of all four journeys, runner Bash syntax and diff whitespace. No live suites were run by Codex. The dedicated Go/Newman files and shared Go/API/whole-app baselines were reviewed and need no changes for this browser assertion correction. The runner was reviewed and remains unchanged; feature selection, scoped cleanup and automatic failed-report hosting remain enabled. Cleanup in the supplied run deleted 69 journaled objects and dropped ams_e2e_20261004170552; exit 130 followed Ctrl+C stopping report hosting. Newman assertion totals were not supplied. Step 7 verification remains pending the browser rerun; retain the passed Go/Newman evidence.

After reviewing/publishing and updating the VPS checkout yourself, run as ams_test_runner from the Fedora repo root:

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 E2E_SPECS='../tests/regression/e2e/generated-renewal-certificates.spec.ts' bash tests/regression/run-vps-isolated-tests.sh
```

Changes remain uncommitted/unpushed. Suggested commit: `test(certificates): account for existing unrestricted signer fixtures`.

### Step 7 verified — run.Xnlhcs passed all four browser journeys

Evidence received 4 October 2026: run.Xnlhcs passed all four dedicated Playwright journeys in **2.2m**: saved-approval recovery 41.6s, external renewal/history 18.0s, SUPER_ADMIN signer management and own ADMIN issuance 56.3s, and own private signing profile 13.4s. This verifies the shared unrestricted-signer baseline correction with all four journeys running together. Storage cleanup deleted 23 journaled objects; isolated database ams_e2e_20261004173713 was dropped; exit status 0. Go/Newman were intentionally not rerun for the browser-only assertion correction.

Combined Step 7 evidence: run.2zwEuQ passed **192 Go tests, 0 failures/skips**, and Newman; run.Xnlhcs passed all four focused Playwright journeys and cleanup. Newman assertion totals were not supplied. **Step 7 implementation and verification are complete. Step 8 (final hardening and broader regression) remains and has not started.** No additional Step 7 rerun is required solely to record this evidence.

Only evidence/status documentation changed in this update. Dedicated Go/Newman/Playwright files, the shared regression baselines and the runner need no changes. Automatic failed-report hosting remains enabled. No live suites were executed, and no commit, push or VPS synchronization was performed by Codex. Suggested documentation commit: `docs(certificates): mark step 7 verified after VPS regression gates`.

### Step 8 first broad VPS gate — browser fixture corrections

Evidence received 5 October 2026 from run.47x15g: **193 Go tests passed, 0 failed/skipped; Newman passed; Playwright reported 10 passes and 8 failures in 8.3m**. All four dedicated certificate journeys passed, including the new recovery/abandonment preview synchronization (43.7s), external renewal (18.4s), generated issuance/signers (55.1s), and own signing profile (13.5s). The broader failures are across seven other browser spec files. Storage cleanup deleted 74 journaled objects and dropped ams_e2e_20261004195349. Both cleanups passed; exit 130 followed Ctrl+C stopping the failed HTML report. Newman assertion totals were not supplied.

The separate supplemental run.5mSUXv passed all three CertificateDetailPage mock cases in **14.9s** (5.1s oversize rejection, 2.8s friendly HTML 413 handling, 4.8s route/renewal/history actions). It deleted 0 journaled objects, dropped ams_e2e_20261004195154 and exited 0. Go/Newman were intentionally disabled. This supplemental gate is verified and does not need rerunning for the following unrelated browser fixture changes.

The attached output and page snapshots establish these corrections:

| Spec | Cause and correction |
| --- | --- |
| auth-cookie-session (two cases) | Account is a menuitem inside the profile menu, not a sidebar link. The fresh-tab case now opens that menu, navigates to Account and verifies its heading before checking cross-tab logout. The expiry mock previously returned a new authenticated session after every logout/reload; it now retains a fixed expiry, transitions to anonymous after logout, supplies AMS product access, clears a seeded mock cookie and verifies anonymous reload with exactly one logout. |
| client-asset-certificates | The certificate renewal duration field is labeled Renewal. Update the label while retaining the 6-month duration, validity, file-action layout and suspended-access assertions. |
| routine-maintenance and scheduler-management | Fixtures named assigned projects they did not create. Each now creates its own unique active project and removes it after its asset, preserving project-backed maintenance/scheduler coverage. |
| single-asset-equipment and template-catalog | API setup tokens became stale when browser login replaced the same user's stored token. All four setup/browser specs now capture that actual browser login response and use its current token for later API verification/cleanup. Login still returns a token; missing login-token output was ruled out. Cleanup errors are attached separately and do not replace the original failure; failed cleanup still fails otherwise passing tests. Relevant cleanup calls are bounded. |
| template-catalog | Align the create action, dialog, name field, submit action and success message with the current test / certificate type labels. Dropdown options are awaited by role rather than falling back based on an immediate count. |
| whole-app-regression | The certificate detail page starts in Generate mode, which has no upload input. Select Upload external document and target Certificate renewal file before asserting the oversize guard. Creation/edit guards retain their existing file inputs. |

These corrections change browser fixtures/assertions only. Production certificate/auth/project behavior, SQL, Go and Newman files are unchanged. Keep the 193 Go passes and Newman pass, along with the four dedicated browser passes and supplemental gate. The dedicated files remain `ams-server/generated_renewal_certificates_integration_test.go`, `api/generated-renewal-certificates.postman_collection.json` and `e2e/generated-renewal-certificates.spec.ts`; they need no edits for these broader-spec fixes. Shared Go regression and system API smoke were reviewed and need no changes. The whole-app browser baseline is updated for the renewal source selector.

The isolated runner was reviewed and needs no change: its certificates-final profile already selects all affected specs, supplies prerequisites/flags, retains timing artifacts, hosts reports on failure, and performs scoped storage/database cleanup. Strict TypeScript checks passed for all seven touched specs and the dedicated certificate spec; discovery still lists 18 tests across 11 files; Bash syntax and diff whitespace passed. User-run evidence is the reproduction loop. Codex did not execute test bodies, start a stack, or commit/push/synchronize files.

After reviewing/publishing/synchronizing these changes yourself, rerun **all 18 browser tests together**, as ams_test_runner from the Fedora repo root:

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='' E2E_PROFILE=certificates-final \
bash tests/regression/run-vps-isolated-tests.sh
```

Return actual browser results, cleanup and exit status, and the run evidence path. No test is removed or skipped to bypass these failures. Preserve automatic failed-report hosting; inspect then Ctrl+C to permit cleanup. The broad browser gate, final timing evidence and PDF sign-off remain pending, so Step 8 is not complete.

The original failed broad run retains certificate timing samples because all four dedicated journeys passed. Its combined summary did not run after the wider Playwright failure. Generate that summary from the existing artifacts, without rerunning requests:

```bash
python3 tests/regression/support/certificate-latency-summary.py \
  --newman-log .vps-test-run/run.47x15g/generated-renewal-certificates.postman_collection.json.log \
  --playwright-dir .vps-test-run/run.47x15g/certificate-timings \
  --output .vps-test-run/run.47x15g/certificate-latency-summary.json
```

Return the printed table or JSON; measured latency values have not yet been supplied. The browser-only rerun produces its own timing summary without Newman samples; keep layer/run provenance when comparing. Final own/competent/long-text/recovered PDF feedback also remains pending. Suggested commit: `test(regression): repair final certificate gate fixtures and selectors`.

### Step 8 second broad browser gate — Dubai calendar fixture correction

Evidence received 5 October 2026: the complete 18-test browser profile now reports **17 passed, 1 failed in 4.2m**. All eight previously failing cases pass, as do all four dedicated certificate journeys. Only the HR/Admin ADMIN product journey failed: its overview fixture displayed **44 days left / Upcoming** instead of **45 days left / Due now**. The supplied output does not include this run's evidence directory, cleanup results or exit status; these remain unrecorded. Retain the earlier 193 Go passes, Newman pass and three supplemental mocked-page passes.

The fixture used UTC today's date while renewal queue SQL compares calendar dates in **Asia/Dubai**. Between 20:00 and midnight UTC, Dubai is already on the following date. The UI correctly classified the resulting 44-day expiry as Upcoming. The browser fixture now derives its calendar date in Asia/Dubai and shares one reference instant for issue/expiry. Its overview assertions target its own unique record row and require the 45-day countdown, record-type policy and Due now state. Production SQL/UI behavior and reminder semantics are unchanged; no timeout increase, skipped case or relaxed status assertion is introduced.

Strict TypeScript checks for the broader specs and dedicated certificate spec passed; Playwright discovery lists both HR/Admin journeys. Runner Bash syntax and diff whitespace checks passed. Codex did not execute test bodies, commit/push or synchronize the VPS. The dedicated Go/Newman/certificate browser files and shared Go/system API/whole-app baselines need no changes for this test fixture correction. The isolated runner already selects HR/Admin and needs no edits; automatic failure report hosting and scoped cleanup remain enabled.

After reviewing/publishing/synchronizing this correction yourself, run **both HR/Admin journeys**, as ams_test_runner from the Fedora repo root. The other 17 browser passes remain valid; Go/Newman do not need repeating for this fixture-only change:

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

Return the two browser results, cleanup summary, exit status and evidence path. Step 8 remains pending this correction's live verification, timing evidence and final PDF feedback. The preceding entry's command can summarize the retained run.47x15g certificate timings without rerunning requests. Suggested commit: `test(hr-admin): align overview expiry fixtures with Dubai dates`.

### Step 8 automated coverage verified — run.VEpZ2d

Evidence received 5 October 2026: **both HR/Admin browser journeys passed in 1.0m**, ADMIN 33.5s and USER/VIEWER 24.4s. This verifies the Dubai-calendar fixture correction. Storage cleanup deleted 0 journaled objects; database ams_e2e_20261004205021 was dropped; exit status 0. Evidence directory: `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.VEpZ2d`. Go/Newman were intentionally not rerun for this fixture-only correction.

Combined Step 8 automated evidence: run.47x15g passed **193 Go tests, 0 failed/skipped**, and Newman; the subsequent full browser profile passed **17 of 18**, including all four dedicated certificate journeys; run.VEpZ2d passes the corrected HR/Admin ADMIN journey and repeats the USER/VIEWER pass; run.5mSUXv passed all **three supplemental CertificateDetailPage mock cases**. Thus all 18 selected browser cases have passing evidence across these runs, not in a single all-green invocation. The 17-of-18 run's evidence path/cleanup/exit summary and detailed Newman assertion totals were not supplied. Earlier interrupted report-hosting runs remain recorded as failed/interrupted rather than relabelled successful.

No further Go/Newman/browser rerun is required solely to record these results. **Step 8 is not yet complete: observed certificate timing evidence and final own/competent/long-text/recovered PDF feedback remain outstanding.** Summarize the retained run.47x15g artifacts using the command above; this reads existing logs/JSON and does not repeat application requests. Return its printed timing table or JSON and final PDF feedback.

This update records evidence only. Dedicated files `ams-server/generated_renewal_certificates_integration_test.go`, `api/generated-renewal-certificates.postman_collection.json`, and `e2e/generated-renewal-certificates.spec.ts`, shared Go/system API/whole-app baselines and the isolated runner need no edits. Failure report hosting and cleanup remain enabled. Codex did not execute live suites, commit/push or synchronize the VPS. The proposed application-wide UTC policy has only been assessed; this result verifies the current Dubai-calendar contract and does not change it. Suggested documentation commit: `docs(certificates): record passing final regression coverage`.

### Step 8 timing evidence received — run.47x15g

The user summarized retained run.47x15g artifacts on Fedora and supplied all four operations in both layers. Evidence: `.vps-test-run/run.47x15g/certificate-latency-summary.json`. The printed output reports 46 successful request samples (17 browser, 29 Newman); controlled faults are excluded. Percentiles use nearest rank. These are observed functional VPS/R2 request timings, not a load benchmark or latency acceptance threshold. Retry samples include completed idempotent retries as well as recovery; different layers remain separate.

| Layer | Operation | Samples | p50 ms | p95 ms | Max ms |
| --- | --- | ---: | ---: | ---: | ---: |
| Browser | External renewal | 2 | 602 | 651 | 651 |
| Browser | Generated issuance | 2 | 808 | 836 | 836 |
| Browser | Generated preview | 10 | 202 | 233 | 233 |
| Browser | Retry | 3 | 547 | 781 | 781 |
| Newman | External renewal | 7 | 587 | 715 | 715 |
| Newman | Generated issuance | 5 | 731 | 863 | 863 |
| Newman | Generated preview | 12 | 186 | 258 | 258 |
| Newman | Retry | 5 | 183 | 710 | 710 |

No operation/layer samples are missing. Minimum values were not included in the pasted table and are not inferred. Together with the preceding combined automated evidence, the timing requirement is satisfied; **final own/competent/long-text/recovered PDF feedback is the only remaining Step 8 item**. No regression rerun is needed solely to record these timings. This update changes documentation only; dedicated Go/Newman/Playwright files, shared Go/system API/whole-app baselines and the runner need no edits. No live suites, commits/pushes or VPS synchronization were performed by Codex. Suggested commit: `docs(certificates): record final regression and latency evidence`.

### Step 8 PDF review started — available local examples

On 5 October 2026, Codex reviewed six existing Downloads PDFs: `examination-preview4.pdf`, `approved-own-examination-preview4.pdf`, `issued-own-examination4.pdf`, `approved-competent-examination-preview4.pdf`, `issued-competent-examination4.pdf`, and `examination-preview-long2.pdf`. These files were downloaded on 4 October between 13:05 and 14:38 local time; no claim is made that they came from the final regression run. The long sample has three pages; the other five have one. All eight pages were rendered with Poppler and visually inspected, with PDF text/image inspection supplementing the visual check. Original PDFs were not altered or re-exported.

The approved logo/rule/title spacing, centered title, dates, equipment/component fields, validity, test/IMCA details, signer/date/signature block, footer and page numbering are consistent in these examples. Removed fields are absent. Accented, Greek and Cyrillic test text renders legibly. Extracted text has no characters outside page bounds; no clipping/overlap was observed. The own-account pair and competent-person pair have matching extracted text except document number; their embedded image stream hashes and positions also match. Own preview `PMS-CE-261004-002-MS1-XX` becomes `...-01`; competent preview becomes `...-02`. These are synthetic test signatures and fixture values, not customer examinations.

One cosmetic observation remains in the older long sample: page 3 shows an empty `REMARKS (continued)` label before Measurements. The trailing newline in the 60-line test remarks produces a final blank paragraph that moves to the next page. All 60 nonempty observations are present, the measurements/signature are readable and the footer is clear. No renderer or template change has been made in this review. Check the latest long attachment before deciding whether this cosmetic detail needs correction.

`recovered-issued-examination.pdf` was not found locally. Its real stored-byte/hash preservation passed the dedicated recovery journey, but its visual inspection remains open. Supply that report attachment and the latest `examination-preview-long.pdf` from a passing certificate journey to finish the outstanding review; if the supplied own/competent pairs differ from the current examples, supply those pairs too. Step 8 is not yet complete. This review changes evidence documentation only; dedicated/shared tests and runner need no edits. No live suites, commits/pushes or VPS synchronization were performed by Codex.

### Step 8 remaining PDFs inspected — 5 October 2026

The user supplied `C:/Users/maisa/Downloads/1examination-preview-long.pdf` (three pages, SHA-256 `857b137af8ec3aa8c149b9fcde05fe2572824c14147d8f56bcf5f933f77d6f69`) and `C:/Users/maisa/Downloads/recovered-issued-examination.pdf` (one page, SHA-256 `7cd9b48e11d8e2d394d34297aa36146d6ea93fc20ca747eebbca0c6ef200ae6a`). All four pages were rendered with Poppler at 110 DPI and visually inspected; text extraction supplemented the review. Original PDFs were not modified. No specific run ID was supplied with these attachments, so their hashes identify the reviewed copies without inferring run provenance.

The recovered document is visually satisfactory: number `PMS-CE-261004-002-R1-01`, issue/signer date 04 Oct 2026, expiry 04 Oct 2027, 12-month validity, D018, `Saved recovery details`, original organization `Porto Marine`, legible synthetic signature/stamp and approved footer. `Changed after approval` is absent, matching the passed recovery journey's approved-snapshot preservation. The attached PDF alone does not prove storage-byte identity; the previously passed real R2 hash/byte assertions supply that evidence. No clipped or overlapping text was observed, and extracted text stays within page bounds.

The new long document uses `PMS-CE-261004-004-MS1-XX` consistently across all three preview pages. All 60 nonempty remarks remain present (17 on page 1, 43 on page 2); measurements and the signer block are readable on page 3. Headers, dates/validity, signature image, footer and page numbering remain consistent. The same cosmetic issue is confirmed: page 3 starts with `REMARKS (continued)` but no nonempty remarks beneath it, because the test's terminal newline adds a blank paragraph after the last observation. No data loss or additional functional failure was found.

Final PDF inspection is now complete, including the recovered document. **The cosmetic continuation-heading disposition and final feature sign-off remain open; Step 8 is not marked complete.** No further attachments are required for the current review. No renderer, template, dedicated Go/Newman/Playwright files, shared Go/system API/whole-app baselines or runner changes were made. No additional live suites, commits/pushes or VPS synchronization were performed by Codex. This is a documentation-only review update, with diff whitespace checked.


### Step 8 empty continuation heading corrected — live verification pending

The user requested removal of the empty Remarks (continued) heading on 5 October 2026. The renderer counted a terminal blank paragraph as a line and paginated it after the last observation. Field rendering now discards only trailing whitespace-only lines before pagination, preserving leading/interior paragraph breaks and the approved snapshot's original text. Stored historical PDF bytes remain unchanged. The approved layout, schema, document numbering, template version, fonts and signature handling are unchanged.

Dedicated Go renderer coverage compares short/long text with LF, CRLF and whitespace-only endings against an unpadded control, and separately protects interior paragraph breaks. The feature Go HTTP/R2 integration case also verifies PDF equality, preserved snapshot whitespace and token validation. Newman adds four requests (400 total), covering clean/padded long previews and token validation. The existing Playwright signer journey performs clean/padded previews through the real UI, asserts PDF equality and unchanged snapshot whitespace, validates the padded token and attaches the corrected examination-preview-long.pdf. All four dedicated browser journeys remain selected; no test is skipped.

Static verification passed: Go compile-only for the renderer and integration packages, go vet, strict dedicated-spec TypeScript, discovery of four browser journeys, collection SDK/JSON parsing and syntax checks of all 404 embedded scripts, runner Bash syntax and diff whitespace. No test bodies or live application/storage requests were executed by Codex. The shared Go harness, system API smoke and whole-app browser baseline were reviewed and need no edits because this change introduces no API or persistence contract. The isolated runner already registers the dedicated suites and retains PDF evidence; it needs no change. Automatic failed-report hosting and scoped cleanup remain enabled.

After reviewing/publishing/updating the VPS checkout yourself, run as ams_test_runner from the Fedora repo root:

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/generated-renewal-certificates.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/generated-renewal-certificates.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

Return the actual Go/Newman/Playwright results, cleanup/database/exit summary and evidence path, plus the new examination-preview-long.pdf from the passing browser report. Verify there is no empty Remarks (continued) heading before Measurements and that all 60 observations, measurements, signer block and page numbering remain readable. Previous automated/timing evidence stays recorded for the previous renderer; it does not substitute for this correction's live gates. A broader 18-case browser rerun is not required solely for this field-rendering fix. Step 8 remains open until these focused gates and updated PDF review pass. Changes are uncommitted/unpushed; no VPS synchronization was performed. Suggested commit: `fix(certificates): prevent empty PDF continuation headings`.


### Step 8 complete — run.yNbzjh and corrected long PDF verified

Evidence received 5 October 2026: the user ran the focused three-layer gate on Fedora. **194 Go tests passed, 0 failed/skipped; Newman passed; all four dedicated Playwright journeys passed in 2.2m.** Browser durations: saved-approval recovery 43.4s, external renewal/history 18.6s, managed signers/own issuance 55.7s, private own signing profile 13.1s. The supplied output does not include detailed Newman assertion totals; these are not inferred. Storage cleanup deleted 73 journaled objects; database ams_e2e_20261004214142 was dropped; exit status 0. Evidence: `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.yNbzjh`. These passes verify the renderer correction and its updated Go/Newman/browser checks. Earlier broad-profile and supplemental-mock passing evidence remains recorded above; this focused invocation is not described as an all-18 browser run.

The retained `certificate-latency-summary.json` reports 50 successful samples (18 browser, 32 Newman), with all four operations in both layers. Controlled faults are excluded and completed idempotent retries remain included. Nearest-rank percentiles on these small functional-run groups are descriptive, not a load benchmark or SLA.

| Layer | Operation | Samples | p50 ms | p95 ms | Max ms |
| --- | --- | ---: | ---: | ---: | ---: |
| Browser | External renewal | 2 | 513 | 644 | 644 |
| Browser | Generated issuance | 2 | 647 | 790 | 790 |
| Browser | Generated preview | 11 | 189 | 220 | 220 |
| Browser | Retry | 3 | 516 | 919 | 919 |
| Newman | External renewal | 7 | 550 | 620 | 620 |
| Newman | Generated issuance | 5 | 656 | 771 | 771 |
| Newman | Generated preview | 15 | 182 | 269 | 269 |
| Newman | Retry | 5 | 168 | 681 | 681 |

The user supplied `C:/Users/maisa/Downloads/step 8/examination-preview-long.pdf`, SHA-256 `406300e4be9e032e213b48406723a70ba9ed44f3034477d34496c0542743d49b`. Codex rendered all three A4 pages at 110 DPI and visually inspected them, supplementing the review with text extraction. All 60 nonempty observations remain: 17 on page 1, 43 on page 2. Page 2's Remarks (continued) heading correctly precedes actual observations; page 3 begins with Measurements and has no empty Remarks (continued) heading. Applied pressure: 10 bar and the complete signer/date/signature block remain readable. Logo, title, repeated preview number PMS-CE-261004-003-MS1-XX, dates 04 Oct 2026 to 04 Oct 2027, 12-month validity, footer and page numbering are consistent. No clipping/overlap or text outside page bounds was found. The original PDF was not modified. The file was supplied with this run summary; no embedded run identifier is claimed.

**All eight implementation steps and agreed verification are complete.** The final cosmetic finding is resolved, and prior own/competent preview/issued and recovered-document visual reviews remain valid. No further regression rerun or PDF attachment is required solely to record this result. Application-wide UTC policy remains a separate assessed proposal, not an implemented change. Completion here verifies the feature; deployment/merging is not claimed.

This update records evidence only. Dedicated Go (`ams-server/generated_renewal_certificates_integration_test.go` plus renderer `certificateissuance/preview_test.go`), Newman (`api/generated-renewal-certificates.postman_collection.json`) and Playwright (`e2e/generated-renewal-certificates.spec.ts`) coverage needs no further edits. Shared `ams-server/integration_regression_test.go`, `api/system-api-smoke.postman_collection.json` and `e2e/whole-app-regression.spec.ts` need no changes for this result or the final renderer fix. The runner already includes the dedicated suites and retains evidence, so no runner change is required. Automatic failed-report hosting and scoped cleanup remain enabled. Codex did not run live suites, commit/push or synchronize the VPS; evidence documentation remains uncommitted for the user's review. Suggested documentation commit: `docs(certificates): mark final regression and PDF review complete`.

### Post-deployment visual fixes — prepared 6 October, verified 7 October 2026

The production screenshots showed a leaking `Examination details` legend over the generated issue-date label, and a competent-person PDF outline touching the date when organization text wraps. The form now labels its disabled fieldset with `aria-label` and uses Cloudscape vertical spacing between dates and optional fields. The renderer accounts for the entire date cell plus 10 points of bottom padding after all wrapped name/organization lines. Existing issued PDF objects are not regenerated; the same snapshot/template contract is retained so saved approvals remain recoverable.

Dedicated coverage was updated in all three layers:

- `ams-server/certificateissuance/preview_test.go`: inspect the actual compressed PDF page content and assert that the signer date baseline clears its border by at least 12 points (10 points plus descender room), for short and wrapped names/organizations and multipage remarks. The supplied earlier long PDF measured only 9.31 points on its short signer block; the old wrapped-block formula leaves still less space.
- `api/generated-renewal-certificates.postman_collection.json`: maintain the long organization fixture consistently through status changes and assert the original organization/date in ordinary and multipage preview snapshots. API assertions do not claim to measure PDF geometry.
- `e2e/generated-renewal-certificates.spec.ts`: assert an accessible examination group, no visible leaking legend, clear date labels and spacing between fields at 320/768/1024/1440px. Use a wrapped organization in the real signer journey, retaining ordinary/long and issued PDF attachments.

Local checks passed: renderer Go compile-only (no test bodies), app and dedicated browser-spec TypeScript checks, collection SDK/JSON validation and syntax checking of all 404 scripts (400 requests), and diff whitespace. No live Go/Newman/Playwright suites, application servers or production changes were run by Codex. The shared `ams-server/integration_regression_test.go`, `api/system-api-smoke.postman_collection.json` and `e2e/whole-app-regression.spec.ts` need no changes because these fixes introduce no API/persistence/route contract. The runner was reviewed and remains unchanged: it already discovers the renderer test and selects the dedicated collection/spec, retains PDF/report evidence, hosts failed reports and cleans only test-owned storage/database resources.

After reviewing, committing/pushing and updating the isolated testing checkout yourself, run as ams_test_runner from `/home/pms/ams-testing/asset-management-system`:

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/generated-renewal-certificates.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/generated-renewal-certificates.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

Return the actual summary/evidence path and the new `examination-preview.pdf` and `examination-preview-long.pdf` report attachments for visual review. Check the form labels on desktop/mobile and padding below DATE with the long organization. The prior 194-Go/three-layer passing run verifies the earlier revision only. After this correction passes isolated verification, normal production deployment remains `ams deploy`; no new database migration or external deployment-tool update is needed. Nothing committed, pushed or synchronized by Codex. Suggested commit: `fix(certificates): correct date field overlap and signer PDF padding`.


#### Verification complete — run.RppPlY, 7 October 2026

The user supplied the completed isolated Fedora summary: **199 Go tests passed, 0 failed/skipped; Newman passed; Playwright passed; storage cleanup passed; database dropped; exit status 0.** Evidence path: `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.RppPlY`. The earlier browser output identifies all four dedicated journeys passing in 2.3m (recovery 46.1s, external renewal/history 18.1s, managed/own signing 57.9s, own profile 13.5s), including the new form-spacing checks at four viewport widths. Newman assertion totals, deleted-object count and database name were not supplied and are not inferred.

The supplied ordinary PDF `C:/Users/maisa/Downloads/examination-preview10.07.2026.pdf` has one A4 page and SHA-256 `74edfb6991fe97bf455ccd77ec5272d4aa7f39fd619de42702fa34a13dcfad58`. The long PDF `C:/Users/maisa/Downloads/examination-preview-long10.07.2026.pdf` has three A4 pages and SHA-256 `88beecf76398e4c575ff1b8e843e923916d7dde1e79b51d25ea1ea71431d1b5e`. Codex rendered every page using Poppler at 110 DPI and inspected all four images, supplemented by text extraction and coordinate checks. Both signer blocks contain the two-line SYNERGY organization and a readable date with visible bottom padding: date baseline-to-border clearance is 13.31 points in each. All 60 long-preview observations remain (17 on page 1, 43 on page 2); page 3 begins with Measurements, without an empty Remarks continuation heading, followed by the complete signer block. Header/logo, number PMS-CE-261004-003-MS1-XX, 04 Oct 2026/04 Oct 2027 dates, 12-month validity and footer/page numbering remain consistent. No clipping, overlap or out-of-page text was found. Original PDFs were not modified. The PDFs were supplied with the result; no embedded run identifier is claimed.

The reported functional timings contain 50 successful samples; controlled faults are excluded. Browser preview p50/p95/max: 205/350/350ms; generated issuance: 863/943/943ms; external renewal: 544/654/654ms; retry: 675/846/846ms. Newman preview: 185/278/278ms; generated issuance: 786/849/849ms; external renewal: 580/911/911ms; retry: 232/762/762ms. The largest supplied successful sample is 943ms. Small functional-run groups are not a load benchmark or SLA.

Both visual corrections now pass their agreed isolated regression and PDF review gates. No additional test/code/runner change or rerun is required solely to record these results. Dedicated Go/Newman/Playwright coverage and shared Go/system API/whole-app baselines remain unchanged in this evidence-only update. The runner already discovers/selects the tests and retains reports/scoped cleanup. Codex only inspected PDFs and recorded evidence; no live suites, Git commit/push, VPS synchronization or production deployment were performed. The fix can now be published with the existing `ams deploy` command; production verification of this correction is not yet claimed. No new migrations or external deployment-tool update is required. Suggested evidence commit: `docs(certificates): record verified date spacing fixes`.


## Project identity across renames and name reuse

Migration 000068 adds project IDs to assets, components and template defaults. The client portal authorizes by the parent asset's project ID for lists, counts, detail, certificate summaries and files. For current write clients, send an explicit `assigned_project_id` to change assignment and `expected_assigned_project_id` with the ID the editor opened. An empty ID string clears an assignment. Omit both fields for an ordinary edit. Legacy name-only requests may preserve an existing assignment or create unassigned equipment. A name-only assignment change returns a reopen-form conflict.

### Focused isolated verification

From the repository root in Bash on the isolated test host:

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
GO_TEST_RUN='TestProjectIdentity|TestCreateAsset|TestUpdateAsset|TestPatchAsset|TestMaintenanceRoutinePlansAndQuarantine|TestMaintenanceComponentAvailability|TestSingleAssetEquipmentCreationRegression' \
NEWMAN_COLLECTIONS='tests/regression/api/client-asset-certificates.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/client-asset-certificates.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- [Go integration tests](../../ams-server/project_identity_integration_test.go) cover upgrade from the previous schema, rename and reuse across grants and certificate file lookup, stale writes, explicit clearing, template defaults and whole-equipment synchronization.
- [Newman client portal collection](./api/client-asset-certificates.postman_collection.json) sets up both project-backed and warehouse equipment and verifies the original and replacement grants.
- [Playwright client portal spec](./e2e/client-asset-certificates.spec.ts) exercises a real staff editor across a rename and a stale reassignment, plus existing client access and suspension.
- The maintained runner already discovers the Go file and includes the Newman collection and browser spec in its applicable profiles. The shared Go, system API smoke and whole-app browser fixtures use IDs for intentional assignments.

### Local verification on 15 December 2026

- Go passed 13 focused tests, including the three project identity tests and related maintenance and asset checks. The seven selected Newman collections completed with zero failures. The focused client portal collection passed 43 assertions. See runs `run.LvfnRm` and `run.Qs63mm` under `.vps-test-run`.
- Both live client portal browser cases passed in `run.q88YgR`. The supplemental template mock initially expected the project field to be absent. After updating it to select a project and check the submitted ID, both supplemental mock cases passed separately against the built frontend.
- The frontend build and lint on changed files passed. Repository-wide lint still reports an existing `react-hooks/set-state-in-effect` error in `AppDatePicker.tsx`. The isolated runs dropped their test databases and cleaned their test storage.
- The full Go suite reproduced the reported 230 passes and one failure in `run.LrAf7Y`. `TestCreateComponent` was still submitting a project name and received HTTP 409. Its fixture now creates a project, submits its ID, and asserts the saved assignment. The full Go rerun in `run.OR4726` passed 231 tests with zero failures or skips.

### Fedora VPS verification on 15 December 2026

- The certificate profile passed with 231 Go tests, Newman, and 28 Playwright tests in `run.HWkFcK`. The run deleted 75 journaled objects, dropped its isolated database, and exited with status 0.
- The five remaining Playwright tests passed in `run.qaAf6F`, for 33 passed across both runs. These cases cover spare parts, shared work orders, AMS overview and equipment showcase. The second run dropped its isolated database and exited with status 0.
- The successful certificate request timings and per-operation sample counts are in `run.HWkFcK/certificate-latency-summary.json`.

For the broader release check, run the full Go and Newman collections and the maintained certificate browser profile from the repository root:

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_PROFILE=certificates-final bash tests/regression/run-vps-isolated-tests.sh
```

### Production rollout checks

1. Before migrating, pause assignment writes and project rename or name reuse on old servers. Keep old clients available for ordinary edits once the updated backend is serving.
2. Rehearse the migration on a copy. Review unmatched labels and equipment whose record predates the matching project. Also review any known renames or reused labels against their original records. A current name match cannot establish historical ownership on its own. Resolve verified assignments through the ID picker and leave disputed rows without client access.
3. Switch every client reader to the ID-based backend before resuming renames and name reuse. Compare access for established, archived and unassigned fixtures. Rehearse fallback on an ID-aware build or pause affected client reads. A fallback to name-based authorization would be unsafe after rename or reuse.

Use this read-only query on the migrated staging copy to list nonblank assignments that require review. The old label remains available for comparing against the original assignment.

```sql
WITH unresolved(record_kind, record_id, assigned_project) AS (
    SELECT 'asset', asset_id, assigned_project FROM assets WHERE assigned_project_id IS NULL
    UNION ALL
    SELECT 'component', component_id, assigned_project FROM components
    WHERE assigned_project_id IS NULL AND component_kind <> 'SELF'
    UNION ALL
    SELECT 'template component', template_component_id, assigned_project FROM template_components
    WHERE assigned_project_id IS NULL
)
SELECT record_kind, record_id, assigned_project
FROM unresolved
WHERE assigned_project ~ '[^[:space:]]'
ORDER BY record_kind, assigned_project, record_id;
```

## P3 product isolation and HR/Admin user management

Migration 69 makes Product Access authoritative for ordinary accounts. Super Admin can use both products. A product administrator can manage ordinary users in their own product. Run the full gate before enabling the coordinated release.

### Focused regression

Run from the repository root as the Fedora test runner.

```bash
RUN_GO_REGRESSION=1 \
GO_TEST_RUN='TestProductUserManagement|TestHRAdminProductAccess|TestHRTrainingMatrix|TestProjectIdentity|TestUserManagementAuditLogs|TestAdminCannot|TestSuperAdminCanChangeUserPassword|TestLogin|TestSession|TestLogout' \
NEWMAN_COLLECTIONS='tests/regression/api/hr-admin-product.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts ../tests/regression/e2e/user-management-permissions.spec.ts ../tests/regression/e2e/auth-cookie-session.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

Run the broader gate after the focused gate passes.

```bash
RUN_GO_REGRESSION=1 E2E_PROFILE=maintenance-final bash tests/regression/run-vps-isolated-tests.sh
```

The dedicated coverage lives in `ams-server/product_user_management_integration_test.go`, `tests/regression/api/hr-admin-product.postman_collection.json`, and `tests/regression/e2e/hr-admin-product.spec.ts`. The test runner already selects HR/Admin and discovers the Go file. The shared Go fixture assigns Product Access to users it creates directly. The system API smoke collection and whole-app browser spec continue using their existing Super Admin workflows.

Authenticated users who lack permission receive HTTP 403. Check that the session remains usable for other allowed actions. Check both the `ACCOUNT_SUSPENDED` and `PRODUCT_ACCESS_LOST` response codes to distinguish account or product suspension from an ordinary permission denial.

### Local verification on 16 December 2026

- `run.4WmQXx` passed all 236 Go tests. This includes migration from a test schema at version 68, product isolation, concurrent grants, audit rollback and existing AMS sessions after a role change. HR/Admin, system smoke, administration, client portal and generated renewal Newman collections all passed. The runner deleted its journaled test storage and dropped the isolated database.
- Twelve browser cases passed in `run.4WmQXx`. The new suspension case found that a second navigation to sign-in could clear the displayed reason. The fix keeps the reason available until the next sign-in attempt.
- The corrected scenario and three cookie-session cases passed in `run.yPmy4e`. The new case covers both whole-account suspension and loss of the sole product, including preservation of the reason after reloading sign-in.

### Fedora release verification on 16 December 2026

- The `maintenance-final` release check passed in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.O5tMBN`. Go passed all 236 tests with zero failures or skips. Newman passed. Playwright passed all 34 tests in 9 minutes.
- The runner deleted 75 journaled storage objects, dropped `ams_e2e_20261216072808`, and exited with status 0.
- `certificate-latency-summary.json` in the run directory contains timings for 50 successful certificate requests across Playwright and Newman. The slowest completed request was a Newman external renewal at 1,220 ms. Controlled faults were excluded.

The isolated release check is complete. The live test deployment is recorded below.

### Cutover from migration 68

Run the read-only report on a restored copy of the pre-cutover database. Set `P3_REHEARSAL_DATABASE_URL` to that copy. Keep the report private because it includes account emails.

```bash
psql "${P3_REHEARSAL_DATABASE_URL:?Set this to the PostgreSQL connection URL for the rehearsal copy}" -X -v ON_ERROR_STOP=1 <<'SQL'
BEGIN READ ONLY;

WITH assignments AS (
    SELECT user_id,
           count(*) AS assignment_count,
           string_agg(product_key || '/' || product_role || '/' || status, ', ' ORDER BY product_key) AS products,
           bool_or(product_key = 'AMS' AND product_role NOT IN ('ADMIN', 'USER', 'CLIENT')) AS unsupported_ams_role,
           bool_or(product_key = 'AMS' AND status = 'ACTIVE') AS active_ams,
           bool_or(product_key = 'AMS' AND product_role = 'CLIENT') AS ams_client
    FROM product_access
    GROUP BY user_id
)
SELECT u.user_id, u.email, u.role AS legacy_role, u.status AS account_status,
       COALESCE(a.products, '') AS assignments,
       (SELECT count(*) FROM user_project_access p WHERE p.user_id = u.user_id) AS project_grants,
       CASE
           WHEN COALESCE(a.assignment_count, 0) > 1 THEN 'BLOCK: multiple products'
           WHEN a.unsupported_ams_role THEN 'BLOCK: unsupported AMS role'
           WHEN u.role = 'SUPER_ADMIN' THEN 'Platform Super Admin'
           WHEN a.user_id IS NULL THEN 'BLOCK: confirm product or preserve revoked access'
           WHEN u.role = 'CLIENT' AND NOT COALESCE(a.ams_client, false) THEN 'REVIEW: legacy Client role differs from assignment'
           WHEN a.products LIKE 'HR_ADMIN/%' THEN 'REVIEW: HR/Admin only at cutover'
           WHEN NOT a.active_ams THEN 'REVIEW: AMS access inactive'
           WHEN a.products <> 'AMS/' || u.role || '/ACTIVE' THEN 'REVIEW: explicit product role takes precedence'
           ELSE 'Ready'
       END AS disposition
FROM users u
LEFT JOIN assignments a ON a.user_id = u.user_id
ORDER BY disposition, u.email;

COMMIT;
SQL
```

- **Confirm accounts with missing assignments.** On the migration-68 build, use the existing Super Admin Product Access API, `POST /v1/platform/product-access`, to record the confirmed `user_id`, `product_key`, `product_role` and `status`. For a confirmed legacy AMS account, use its current AMS role. Set the assignment to `SUSPENDED` when the review identifies an account that should have no access. A deleted historical assignment and an account that never had an assignment both appear as missing.
- **Resolve multiple or unsupported assignments.** Confirm which product the account belongs to. On the migration-68 build, remove the incorrect assignment using the existing Product Access API and correct unsupported product roles. Keep explicit suspensions. Verify the selected product, role and status with the account owner or administrator when the legacy role differs. AMS Clients also need their existing separate project grants.
- **Rehearse the upgrade.** Start with a restored copy on migration 68. Confirm migration 69 stops when a blocking row still exists. After clearing the blocking rows, migrate a fresh rehearsal copy with the reviewed assignments. Verify an account in each status, a Client with and without a project grant, and a formerly dual-access account. Existing audit entries without a reliably known product remain available in Super Admin's AMS audit view.
- **Deploy the migration, API and browser together.** Pause account and Product Access writes during the cutover, recheck the production inventory, apply the reviewed corrections, and confirm the report has no blocking rows before migrating. Reopen the products after every instance serves the new checks. Verify both products with Super Admin and the reviewed accounts. If rollout has to pause, keep access restricted until the serving build enforces the reviewed assignments.

For the browser check, open two separate browser sessions. Sign in as an HR/Admin administrator in one and as an ordinary HR/Admin user in the other. Suspend the ordinary account from **HR/Admin → Users**, then return to their tab. The next session check should return them to sign-in with **Your account is suspended.** Reactivate the account and confirm that a fresh sign-in is required. Check that a permission denial while the account remains active leaves the user signed in.

If migration 69 rejects unassigned accounts during deployment, its transaction rolls back and the deploy script leaves the backend stopped. Keep the release backup. Check `schema_migrations` and confirm both the `ams_accounts` view and the `product_access_one_product_per_user` index are absent before repairing a version 69 dirty marker. For confirmed AMS test accounts that should stay inactive, insert a suspended AMS Product Access row using their existing account role and the `allocate_display_id` function. Leave Super Admin and existing assignments out of that correction. Once the blocking rows are resolved and the schema is confirmed to be at 68, use `migrate force 68` to repair the version marker, then retry the deployment so migration 69 runs again.

### Live test deployment on 16 December 2026

- The first deployment stopped at migration 69 because six ordinary accounts had no Product Access assignment. The operator confirmed the dirty marker and absence of the new view and index, then assigned those accounts suspended AMS access. Super Admin was excluded from the account update.
- The retry applied migration 69 and passed backend health after the first connection attempt was refused during startup. A separate `migrate version` check returned clean version 69. The successful release backup is `/home/pms/ams-deploy/backups/release-20261216T080202Z.OQSbAU`.
- Live browser verification is open. Sign in as Super Admin, open Asset Management, switch to HR/Admin, and open **Users**.

### HR/Admin Users sidebar icon

The **Users** link uses the people icon already used for Client access. The HR/Admin product Playwright case checks the icon on the sidebar link before opening Users. Run this focused check from the Fedora repository root.

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts --grep=administrators.manage.their.own' \
bash tests/regression/run-vps-isolated-tests.sh
```

The change is limited to sidebar styling. The Go and Newman fixtures, shared smoke checks, and runner need no updates.

## P5 password recovery after credential changes

Changing an account's email or password through account management, self-service, or password recovery revokes outstanding reset links and existing sessions in the same transaction. The change uses the existing reset-link and session tables. A queued recovery email is skipped when its link has been used, revoked, or expired, or when the recipient is no longer the account's address. Recovery links already sent are checked again at redemption.

Run from the Fedora test checkout root. The runner generates an isolated reset-email encryption key, disables SMTP delivery, and lets Playwright inspect the encrypted jobs in the test database.

```bash
RUN_GO_REGRESSION=1 \
GO_TEST_RUN='TestPasswordRecovery|TestProductUserManagementAuditRollback|TestUpdatePassword|TestSuperAdminCanChangeUserPassword' \
NEWMAN_COLLECTIONS='tests/regression/api/password-recovery.postman_collection.json tests/regression/api/system-api-smoke.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/forgot-password.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- [Go recovery tests](../../ams-server/password_recovery_integration_test.go) check all three credential-change paths, existing sessions, fresh links, and a redemption racing an administrator reset. The [account audit tests](../../ams-server/product_user_management_integration_test.go) verify that a failed audit write also rolls back link revocation.
- [Newman recovery collection](./api/password-recovery.postman_collection.json) checks the public recovery response and the session and sign-in behavior after credential changes. The shared system smoke collection now expects the old session to expire when the user changes their password.
- [Playwright recovery spec](./e2e/forgot-password.spec.ts) opens the old emailed link after an administrator corrects the email, then uses a fresh link and signs in. The isolated runner includes the dedicated collection and spec by default. The shared whole-app browser spec does not exercise password recovery or password changes.

Local verification on 16 December 2026 passed all eight focused Go tests in `run.NY2omb`. The dedicated Newman collection and system API smoke collection passed in `run.f35ieA`, along with all eight password-recovery Playwright cases. The frontend production build also passed.

## Edit AMS access in Administration

Sign in as Super Admin and open **Administration → Users → Edit** for a user with suspended AMS access. Change **AMS access** to **Active** and save. The user can sign in again if their **Account status** is also Active. Changing AMS access preserves the account status and writes an audit entry.

Run the focused regression from the Fedora test checkout root.

```bash
RUN_GO_REGRESSION=1 GO_TEST_RUN='TestProductUserManagementAMSAccessStatus' \
NEWMAN_COLLECTIONS='tests/regression/api/admin-surface-regression.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/user-management-permissions.spec.ts --grep=reactivates.AMS.access' \
bash tests/regression/run-vps-isolated-tests.sh
```

Coverage is in the existing [Go product management tests](../../ams-server/product_user_management_integration_test.go), [administration Newman collection](./api/admin-surface-regression.postman_collection.json), and [user management Playwright spec](./e2e/user-management-permissions.spec.ts). The runner already selects the collection and includes the spec in the full profiles. The shared smoke suites continue to use the existing account workflow.

In Fedora run `run.4W2zK8`, the HR/Admin browser case passed. The AMS case stopped before opening **Edit user** because the account email appeared in both the Users table and the audit log. The corrected assertion selects the Users table by its **AMS access** column and waits for both account and product status to read **Active** after saving. Rerun just that browser case from the Fedora test checkout root.

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 \
E2E_SPECS='../tests/regression/e2e/user-management-permissions.spec.ts --grep=reactivates.AMS.access' \
bash tests/regression/run-vps-isolated-tests.sh
```

## Edit HR/Admin product access

Sign in as Super Admin and open **HR/Admin → Users → Edit**. Set **HR/Admin access** to **Suspended** and save. The user's existing session ends on its next protected request. Set **HR/Admin access** back to **Active** and verify the user can sign in again if the account is active. Check that the history includes the product access change. An HR/Admin administrator's editor offers account status for ordinary users, and the API rejects attempts by that administrator to change product access.

Run from the Fedora test checkout root.

```bash
RUN_GO_REGRESSION=1 GO_TEST_RUN='TestProductUserManagementHRAccessStatus' \
NEWMAN_COLLECTIONS='tests/regression/api/hr-admin-product.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts --grep=administrators.manage.their.own' \
bash tests/regression/run-vps-isolated-tests.sh
```

The runner already selects the dedicated [Go tests](../../ams-server/product_user_management_integration_test.go), [HR/Admin Newman collection](./api/hr-admin-product.postman_collection.json), and [HR/Admin Playwright spec](./e2e/hr-admin-product.spec.ts). The shared smoke suites continue to use the existing account workflow.

## Check password reset links before showing the form

Open a missing, expired, revoked, or used link. The page displays **Reset link unavailable** and **This link is invalid or has expired.** Check that the message is the only content beneath the heading. A valid link opens the password form without consuming the link. If the link is revoked while the form is open, submission shows the same unavailable state. A temporary validation failure offers a retry.

Run from the Fedora repository root.

```bash
RUN_GO_REGRESSION=1 GO_TEST_RUN='TestPasswordRecovery' \
NEWMAN_COLLECTIONS='tests/regression/api/password-recovery.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/forgot-password.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

The [Go recovery tests](../../ams-server/password_recovery_integration_test.go), [Newman recovery collection](./api/password-recovery.postman_collection.json), and [Playwright recovery spec](./e2e/forgot-password.spec.ts) cover the public check and the reset workflow. The existing runner already selects these suites.

## A2 blank project names and warehouse access

Project creation and rename trim the name before validation. A blank result returns HTTP 400. Migration 70 blocks blank names on new inserts and updates, including direct database writes. The constraint uses `NOT VALID` so a legacy row with a blank name can keep its project ID and equipment assignments through the upgrade. Warehouse equipment can still be saved without a project and remains outside client grants.

Run from the Fedora test checkout root.

```bash
RUN_GO_REGRESSION=1 GO_TEST_RUN='TestProjectIdentity' \
NEWMAN_COLLECTIONS='tests/regression/api/client-asset-certificates.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/client-asset-certificates.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

The [Go project identity tests](../../ams-server/project_identity_integration_test.go), [client portal Newman collection](./api/client-asset-certificates.postman_collection.json), and [client portal browser spec](./e2e/client-asset-certificates.spec.ts) cover project-name rejection and the existing warehouse boundary. The maintained runner profiles already select the focused files. The shared smoke suites need no fixture changes.

Local isolated run `run.ChKbfv` passed five Go tests, 45 Newman assertions, and both Playwright cases. The upgrade test preserved a legacy blank project's ID and asset assignment, then validated the constraint after the project was renamed.

Before or after migration 70, run this read-only query in the target database to identify projects that require review.

```sql
SELECT project_id, project_name, status
FROM projects
WHERE btrim(project_name, U&'\0009\000A\000B\000C\000D\0020\0085\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000') = ''
ORDER BY project_id;
```

Give any reported project a confirmed name through **Client access → Projects**. Once the report is empty, PostgreSQL can confirm the constraint against all existing rows.

```sql
ALTER TABLE projects VALIDATE CONSTRAINT projects_name_not_blank;
```

## W2 quarantine reports and C1 certificate write conflicts

Run from the Fedora repository root.

```bash
VERIFY_MAINTENANCE_UPGRADE=1 RUN_GO_REGRESSION=1 \
GO_TEST_RUN='TestMaintenance|TestAMSOverview|TestPatchCertificate|TestCertificateMetadata|TestUploadCertificate|TestGetCertificateSignedURL|TestGeneratedRenewalBaseline|TestGeneratedRenewalExternalHTTP' \
NEWMAN_COLLECTIONS='tests/regression/api/routine-maintenance.postman_collection.json tests/regression/api/ams-overview.postman_collection.json tests/regression/api/system-api-smoke.postman_collection.json tests/regression/api/generated-renewal-certificates.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/routine-maintenance.spec.ts ../tests/regression/e2e/generated-renewal-certificates.spec.ts ../tests/regression/e2e/equipment-showcase.spec.ts --grep=records.working.hours|external.renewal.publishes|manages.equipment.and.certificates' \
bash tests/regression/run-vps-isolated-tests.sh
```

- **W2.** Migration 71 copies each existing hold's original reason, reporter and time as report 1. Two new reports for the same equipment appear separately on the same open hold. A release submitted after another report arrives returns HTTP 409. Reopen the hold, review the additional report and clear any blocking work orders before releasing.
- **C1.** Open a certificate edit form, publish a renewal in a second tab and try to save from the first tab. Expect the reopen message. The renewed dates, status and document stay current. A notes-only edit from a freshly opened form saves without changing them. The API tests also cover initial and file-only uploads, missing revisions and rejected direct replacement on published certificates.

Local isolated verification passed the migration rehearsal, 27 Go tests, four Newman collections and all three selected Playwright cases across runs. Run `run.6Flv3u` contains the migration, Go, Newman and two browser results. Run `run.IBaosN` passed the expanded maintenance API checks. Run `run.wqhRGO` passed the inline Equipment Showcase browser check after the test was updated to wait for the certificate list to refresh.

Pause certificate and quarantine writes before deploying migration 71 with the API and frontend. Resume writes when every serving instance records red-tag reports and enforces the revised write checks. Forms that were already open may need to be reopened. If a rollback is needed, preserve migration 71 and its report history, and pause the affected writes until a build with the same checks is available.

## Dashboard Open workspace routing

From the repository root in a configured isolated checkout, run the Equipment Showcase focused gate:

```bash
GO_TEST_RUN='^Test(EquipmentShowcase|SingleAssetEquipmentCreationRegression|TemplateConfigurationAndSpinUpRegression|UpdateAsset|PatchAsset|CreateCertificate|PatchCertificateStatus)$' \
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/single-asset-equipment.postman_collection.json tests/regression/api/equipment-showcase.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/equipment-showcase.spec.ts ../tests/regression/e2e/single-asset-equipment.spec.ts ../tests/regression/e2e/shared-work-orders.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

The dashboard journey selects regular equipment older than the first Showcase page, checks its selected detail, confirms admin Edit remains separate, and verifies diving and unclassified destinations. The focused API and Go tests verify the classification metadata consumed by the dashboard and its Showcase detail link. This does not change the API or schema. The existing `maintenance-final` profile already includes these suites; run the broader Equipment Showcase release gate before merging.

The first isolated Fedora run stopped in Go before Newman and Playwright: standalone equipment can have a null top-level `equipment_type_id` despite a `SHOWCASE` scope. Its type comes from `GET /asset/:id/single-equipment`, while componentized equipment uses the main asset record. The dashboard and linked-details lookup now use their respective sources. A subsequent Fedora run reached the Showcase certificate edit but received the intended HTTP 409 because its fixture omitted the current renewal version. The Go regression now verifies the rejection, reads the current certificate version and verifies that an edit with that version succeeds. No production certificate behavior changed.

**Verified on a disposable local stack:** run `run.sskNla` ran the focused command above against local PostgreSQL, local S3-compatible test storage, and Chromium. Go passed 7 tests; Newman passed 52 requests and 52 assertions across both collections; Playwright passed all 4 tests, including the real Dashboard journey. Storage cleanup passed, the isolated database was dropped and the runner exited 0. Repeat on the configured Fedora checkout before deploying; the broader `maintenance-final` profile was not run.

### Maintenance-final follow-up: preview and browser regressions

The generated-preview test deliberately writes certificate reference fields twice. Migration 52 advances the certificate version on both writes. Compare the full certificate row across each preview operation, starting from a fresh expected snapshot after deliberate fixture changes; continue checking stale-source rejection and no database or storage drafts. The original assertion failed on unmodified `ams-audit` in isolated baseline run `run.4APUab`, before any workspace routing changes.

The reset form now treats the existing HTTP 204 response as successful query data; the token rules and server API are unchanged. The browser suite checks that an old link is rejected after an administrator changes the email, and that a valid replacement link resets the password. Browser-only fixture fixes wait for filtered asset options, separately assert Showcase and unclassified routes, hold the session response during the loading check, use password field labels, distinguish the inline signature error from its screen-reader announcement, and stage real 10 MB + 1 byte files so the browser upload size-limit flow does not depend on a large DevTools message.

Run the full gate from the root of the configured isolated Fedora checkout:

```bash
GO_TEST_RUN='' RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_PROFILE=maintenance-final NEWMAN_COLLECTIONS='' E2E_SPECS='' \
bash tests/regression/run-vps-isolated-tests.sh
```

Use UTF-8 PostgreSQL and an approved test bucket with conditional writes enabled. Do not use production services or weaken conditional-write assertions to accommodate storage emulators.

**Split isolated evidence:** broad run `run.wNz6i5` passed all 248 Go tests, 13 Newman collections (957 requests, 745 assertions), and 42 of 43 Playwright tests. The only timeout was Playwright transferring the buffered oversized upload over DevTools. Whole-app rerun `run.JSG5AV` passed both cases using the temporary-file fixture, including both oversized-upload assertions. Cleanup passed in both runs. This is not a single green broad run on the final diff; repeat the full command on that diff before deployment.

## Dashboard routing and diving component workspace follow-up

Run from the root of the configured isolated Fedora checkout.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
GO_TEST_RUN='^Test(EquipmentShowcase|DivingComponentWorkspaceRecord)$' \
NEWMAN_COLLECTIONS='tests/regression/api/equipment-showcase.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/equipment-showcase.spec.ts ../tests/regression/e2e/diving-component-workspace.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- The Dashboard browser check returns HTTP 503 from the standalone equipment lookup and verifies the Dashboard remains available. It then retries the lookup, classifies an asset, and confirms that returning to the Dashboard opens the newly classified record. Browser Back and Forward restore the classification dialog while preserving the selected Showcase tab.
- The diving component browser check covers staff direct entry, return to the exact system record, reload, and register exclusion. Go verifies the record returned to a staff account and the scope of an unclassified warehouse record. Newman checks exact record fields for a project-backed diving system and verifies that a warehouse Showcase record has a different scope.
- The `maintenance-final` profile includes both browser specs. Run the full gate above on the final branch before deployment.

Fedora run `run.gT8EBk` passed both Go tests and the Equipment Showcase Newman collection. The frontend build stopped before Playwright because the lockfile installed `write-excel-file` 4.1.1, while the HR/Admin spreadsheet export uses the 4.1.8 API. The frontend manifest and lockfile now pin 4.1.8 again. A clean local `npm ci` installed 4.1.8 and `npm run build` passed. To rerun only the pending browser checks from the configured Fedora checkout, use the following command.

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/equipment-showcase.spec.ts ../tests/regression/e2e/diving-component-workspace.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```


## W4 certificate archive and C3 approval protection

Run this from the configured isolated Fedora checkout. Migration 72 adds certificate archive and inspection cancellation metadata. The upgrade rehearsal crosses schema 71 with an existing inspection and verifies that the same work-order ID is retained after archive.

```bash
VERIFY_MAINTENANCE_UPGRADE=1 RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
GO_TEST_RUN='TestCertificateArchive|TestInspection|TestDeleteCertificate|TestDeleteComponentCascades|TestSingleAssetEquipmentCreationRegression|TestGeneratedRenewalBaseline' \
NEWMAN_COLLECTIONS='tests/regression/api/shared-work-orders.postman_collection.json tests/regression/api/system-api-smoke.postman_collection.json tests/regression/api/generated-renewal-certificates.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/shared-work-orders.spec.ts ../tests/regression/e2e/generated-renewal-certificates.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- Go and PostgreSQL verify fixed component assignment, durable inspection identity, unfinished approvals and failed cleanup, active-summary exclusion, archive and approval ordering, and skipped Email and ClickUp jobs already queued.
- Newman verifies archive and retained cancellation history, Dashboard exclusion, archived rows in the equipment workspace and the failed approval identified in the archive conflict.
- Playwright verifies the dimmed certificate on its original component and walks through the recovery and archive controls.
- The isolated runner drops retained fixture records with the test database and removes scoped test objects from storage. Dependent test fixtures use distinct category sort orders because protected certificate history and its parents stay in the database until cleanup.
- The certificate UI uses Archive. Legacy Delete calls can still remove unused rows that pass the existing dependency checks. Calls that would erase evidence, approvals or inspection history return a conflict.

Local run `run.mKOdtF` passed the populated upgrade rehearsal, nine focused Go tests and all three focused Newman collections. The four certificate browser cases passed in `run.erDCHy`. The shared work-order case passed in `run.k672EW` after correcting its link locator to include the work-order number.

Local run `run.lRBE4n` passed the upgrade rehearsal and the three certificate archive Go tests after the final lifecycle guard and race coverage updates. The broader `maintenance-final` run `run.tULbZh` passed 252 Go tests, 13 Newman collections and 41 of 44 Playwright cases. The other three browser cases reached fixture cleanup and received the expected deletion conflict for protected history. Their fixtures now rely on the isolated database cleanup. All three corrected cases passed in `run.TH5yEq`, so the browser coverage is green across the two runs.

Fedora focused run `run.BtMiEH` exited 0. All nine Go tests passed with zero failures or skips, and Newman and Playwright passed. Cleanup removed 53 journaled objects and dropped the isolated database. The runner evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.BtMiEH`. The migration 72 rehearsal output is recorded separately in `maintenance-upgrade.log` when the focused command above is used.

Use `E2E_PROFILE=maintenance-final` with empty `E2E_SPECS` and `NEWMAN_COLLECTIONS` for the full release check. Deploy migration 72, the API, reminder workers and frontend together. Keep migration 72 in place for fallback after the first archive. Pause the affected writes and reminder processing until the serving build enforces archived state.

## Inspection cycle identity during Certificate publication

Migration 79 closes the prior Inspection Work Order by its ID while publication holds the Certificate lock. A scan that waits on the same lock checks eligibility again before inserting. A renewal due within 30 Dubai calendar days can open its own Inspection immediately. Replaying the approval keeps that successor open.

Run from the repository root in the configured isolated Fedora checkout after the changes are available there.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 VERIFY_MAINTENANCE_UPGRADE=1 RECLAIM_TEST_PORTS=0 \
GO_TEST_RUN='TestInspection|TestCertificateArchive|TestGeneratedRenewalApprovalPublicationRollbackAndStaleFence|TestGeneratedRenewalExternalPublicationRollbackAndFences' \
NEWMAN_COLLECTIONS='tests/regression/api/shared-work-orders.postman_collection.json tests/regression/api/generated-renewal-certificates.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/shared-work-orders.spec.ts ../tests/regression/e2e/generated-renewal-certificates.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- [Go integration](../../ams-server/shared_work_orders_integration_test.go) checks both transaction orderings, the exact completed ID and issuance link, a separate short-validity successor, replay, long validity and Certificate Archive. The populated upgrade rehearsal still exercises migration 72 with an existing Inspection before advancing to the latest schema.
- [Newman](./api/shared-work-orders.postman_collection.json) creates its own equipment, pending Inspection and signer. It confirms that a short renewal closes that Inspection and that replay leaves the successor open.
- [Playwright](./e2e/shared-work-orders.spec.ts) publishes external evidence on isolated equipment, verifies both IDs through the register and opens each Work Order to check its status. Generated renewal and publication rollback remain covered by their focused suites.

Fedora focused run `run.ctkqDU` exited 0. Go passed 13 tests with zero failures or skips, both selected Newman collections passed, and Playwright passed all seven tests, including the short-renewal successor case. Cleanup removed 53 journaled storage objects and dropped the isolated database. The runner evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.ctkqDU`.

The runner already includes both collections by default and both browser specs in the `maintenance-final` profile. Before deployment, run the broad `maintenance-final` gate with empty `GO_TEST_RUN`, `NEWMAN_COLLECTIONS` and `E2E_SPECS`, and keep the maintenance upgrade rehearsal enabled. Apply migration 79 before deploying the updated Go query. The database keeps responsibility for closing the prior Inspection, including during an application rollback. Leave the corrected migration in place when reverting the application so the old timestamp filter does not return.

## Template spin-up completeness

Migration 80 verifies that every stored template component and test has a matching installed row and copied position before the Asset transaction commits. Template reads keep legacy members visible even when their catalog parent placement is unresolved. An incomplete copy responds with HTTP 409 and identifies the first affected template member. Empty templates remain valid.

Before any production correction, use the following inventory in a PostgreSQL client connected with read-only access. It lists each affected template component and the number of tests at risk. Review the catalog scope and parent IDs with the catalog owner. Apply migration 80 before rolling out the API. Keep migration 80 in place during application rollback to protect Asset creation.

```sql
BEGIN READ ONLY;
SELECT tc.template_id, tc.template_component_id, tc.display_id, tc.name,
       csc.scope_id, tc.scope_category_id, csc.main_category_id,
       count(tct.template_component_test_id) AS affected_tests
FROM template_components tc
LEFT JOIN catalog_scope_categories csc USING (scope_category_id)
LEFT JOIN catalog_scope_main_categories parent
       ON parent.scope_id = csc.scope_id AND parent.main_category_id = csc.main_category_id
LEFT JOIN template_component_tests tct USING (template_component_id)
WHERE parent.scope_id IS NULL
GROUP BY tc.template_id, tc.template_component_id, tc.display_id, tc.name,
         csc.scope_id, tc.scope_category_id, csc.main_category_id
ORDER BY tc.template_id, tc.display_id;
COMMIT;
```

Run the following from the repository root of the configured isolated Fedora checkout.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
GO_TEST_RUN='TestTemplateSpinUp|TestTemplateDetachment|TestTemplateConfiguration|TestPredeploymentUpgrade77And78' \
NEWMAN_COLLECTIONS='tests/regression/api/template-catalog.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/template-catalog.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- [Go integration](../../ams-server/template_detachment_integration_test.go) models a legacy placement committed before migration 78. It verifies that the editor sees both stored members, that migration 80 rejects the partial copy without leaving an Asset, and that both components and tests can be copied after repair. It also checks the Asset created before the change.
- [Newman](./api/template-catalog.postman_collection.json) and [Playwright](./e2e/template-catalog.spec.ts) exercise valid spin-up, including an empty template. Public routes enforce current catalog placement constraints. The Go fixture supplies the legacy failure case directly in disposable PostgreSQL.
- The template collection remains in the default Newman set and the browser spec remains in the extended profiles. Use the broad `maintenance-final` gate before deployment.

The focused Fedora run `run.7X6r2u` passed four browser tests and failed the empty-template heading assertion. The failure snapshot showed the requested Asset, zero components and the empty state. The page adds its availability tag to the heading's accessible name. The corrected test checks the Asset name within the level-one heading and asserts the empty state directly, then confirms the component list through the API.

Local Windows run `run.5qOmoL` passed 11 Go tests and all 41 Newman assertions. It reproduced the same browser locator failure, with four other Playwright tests passing. The isolated browser rerun `run.f3hhwP` passed the corrected empty-template test and exited 0. Both runs completed database and storage cleanup.

Fedora VPS rerun `run.baK0xh` passed all selected checks after the locator correction. Go passed 11 tests with zero failures or skips, and Newman and Playwright both passed. Storage cleanup found zero journaled objects, the runner dropped the isolated database, and the run exited 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.baK0xh`.

## Stock lock ordering during Work Order cancellation

Cancellation validates each usage entry while holding the Work Order lock. It then locks each affected balance once in store and part order. Separate returns to the same balance use the updated quantity and retain their own audit entries. A repeated cancellation still returns HTTP 409.

Run from the repository root of the configured isolated Fedora checkout.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
GO_TEST_RUN='TestMaintenanceCancellationLocksSharedStockInOrder|TestMaintenanceInventoryTransactions' \
NEWMAN_COLLECTIONS='tests/regression/api/spare-parts-inventory.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/spare-parts-inventory.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- [Go integration](../../ams-server/maintenance_integration_test.go) holds the first stock row while cancellations on different Assets submit opposite orders. Both must wait before locking the second row. It also checks a stale final entry, two entries sharing a balance, final stock, one audit credit per return, and replay.
- [Newman](./api/spare-parts-inventory.postman_collection.json) returns two usage entries to the same Warehouse balance and checks the net balance after replay. [Playwright](./e2e/spare-parts-inventory.spec.ts) enters two returns for the same worksite balance in the cancellation dialog and checks the final count and both history entries.
- The existing runner already includes this collection and the browser spec is in the `maintenance-final` profile. The lock ordering change uses the existing schema and queries.

Fedora VPS run `run.Qs7XfU` passed both selected Go tests with zero failures or skips, the Newman inventory collection, and both Playwright tests. Storage cleanup found zero journaled objects, the isolated database was dropped, and the runner exited 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.Qs7XfU`.

## Shared client Asset visibility

Migration 81 adds the `client_visible_assets` view. Client list, detail, Certificate, download and facet queries use the same active account, Product Access, project and grant checks. Staff summary and category reads explicitly select staff scope. Apply the migration before deploying the updated API. Keep the view in place during an application rollback. Existing signed download URLs remain usable until their storage expiry, which is set to five minutes. Suspension blocks fresh URLs immediately.

Run from the repository root in the configured isolated Fedora checkout.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
GO_TEST_RUN='TestProjectIdentity|TestProductUserManagement|TestClient' \
NEWMAN_COLLECTIONS='tests/regression/api/client-asset-certificates.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/client-asset-certificates.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- [Go integration](../../ams-server/project_identity_integration_test.go) compares two clients, project rename and name reuse, Warehouse, archive, account and Product Access suspension, grant suspension, staff access and projection totals. Its storage-backed subtest downloads the original issued URL after grant suspension and confirms a fresh URL request returns 404. Review the skip summary. This subtest requires configured storage and the isolated storage journal.
- [Newman](./api/client-asset-certificates.postman_collection.json) checks lists, Certificate totals, bookmarked details, facets and fresh download requests after suspension. [Playwright](./e2e/client-asset-certificates.spec.ts) reloads the bookmarked detail after suspension and then verifies an empty client register.
- The Newman collection is in the default set and the browser spec is in `certificates-final` and `maintenance-final`. Before release, compare the old and new list, count and Certificate query plans with `EXPLAIN (ANALYZE, BUFFERS)` on a representative isolated dataset. Check index use and timings for a client with several projects, a filtered page of Assets, and a direct Certificate lookup.

Fedora run `run.rCS4y0` passed 11 Go tests, including the client visibility and previously issued download checks. Two upgrade fixtures failed because they rolled back migrations 68 or 69 while the migration 81 view still depended on them. Both fixtures now apply migration 81 down first and restore it after replaying the older upgrade. The Go failure stopped Newman and Playwright. The isolated database and storage cleanup succeeded.

Fedora rerun `run.BjygiH` passed all 13 Go tests with zero failures or skips, the Newman client portal collection, and the Playwright client portal spec. Cleanup deleted one journaled storage object and dropped the isolated database. The runner exited 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.BjygiH`.

## Server-provided Product Access and user management choices

Login, session refresh and product discovery publish the same effective Product Roles and manageable user roles. The browser uses them to display product navigation and user-management choices. Account writes still check current Product Access and session under lock. Deploy the API before the updated frontend so the browser receives the new `products` field. Existing response fields stay available for older clients. This change requires no database migration.

Run from the repository root of the configured isolated Fedora checkout.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
GO_TEST_RUN='TestProductUserManagement|TestLogin|TestGetSession' \
NEWMAN_COLLECTIONS='tests/regression/api/hr-admin-product.postman_collection.json tests/regression/api/admin-surface-regression.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts ../tests/regression/e2e/user-management-permissions.spec.ts ../tests/regression/e2e/auth-cookie-session.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- [Go integration](../../ams-server/product_user_management_integration_test.go) compares login, session and discovery for HR/Admin and AMS roles. It also checks direct write denials, role demotion, audit rollback and product isolation.
- [Newman](./api/hr-admin-product.postman_collection.json) verifies the choices returned to delegated administrators alongside existing direct route checks. The AMS administration collection covers the existing management workflow.
- [Playwright](./e2e/hr-admin-product.spec.ts) verifies administrator versus delegated role choices and refresh after demotion. The AMS permissions and cookie session specs check the existing browser workflows. The opt-in [mocked pages spec](./e2e/refactored-pages-mocked.spec.ts) also has updated session fixtures. To verify it separately, use `RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 E2E_SPECS='../tests/regression/e2e/refactored-pages-mocked.spec.ts' bash tests/regression/run-vps-isolated-tests.sh` in the same checkout.

The maintained runner already includes both API collections and all three browser specs in the extended profiles. Use the broad `maintenance-final` profile for pre-deployment verification.

Fedora VPS run `run.Ntzepy` passed 15 Go tests with zero failures or skips, both Newman collections, and all 20 Playwright tests. The frontend build succeeded. Cleanup deleted one journaled storage object and dropped the isolated database. The runner exited 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.Ntzepy`.

## Batched template signer requirement reads

Template configuration reads batch signer requirements within the existing read-only snapshot. The component tests endpoint uses the same lookup. Each endpoint skips the lookup for zero tests and runs it once for any nonempty list. This change requires no migration.

Run from the repository root of the configured isolated Fedora checkout.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
GO_TEST_RUN='TestTemplateConfiguration|TestTemplateSpinUp|TestTemplateDetachment|TestPredeploymentInactiveRequirement' \
NEWMAN_COLLECTIONS='tests/regression/api/template-catalog.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/template-catalog.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- [Go integration](../../ams-server/template_catalog_integration_test.go) traces the rule query for zero, one and 100 assigned tests. It checks response parity across both configuration formats and the component endpoint, category ordering, per-test rule isolation and inactive rules. The existing snapshot test checks a concurrent configuration replacement.
- [Newman](./api/template-catalog.postman_collection.json) assigns the same catalog test to two components, restricts signing on one, and compares the restricted component's response with its entry in the full configuration.
- [Playwright](./e2e/template-catalog.spec.ts) checks that the editor saves the expected signer category and preserves it after deactivation, reload and a concurrent edit conflict.

The Newman collection is registered in the default set, and the browser spec is included in the extended runner profiles. The existing runner setup covers all three layers.

Fedora VPS run `run.ZI99WR` passed all 15 selected Go tests with zero failures or skips, the Newman template catalog collection, and all five Playwright tests. The frontend build succeeded. Storage cleanup found zero journaled objects, the isolated database was dropped, and the runner exited 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.ZI99WR`.

## Shared catalog and picker reads

The Catalog, template pages, Asset Workspace and component editor reuse category pages by Catalog Scope. Explicit category placements take precedence and older category IDs keep their fallback. Staff Certificate Type pickers and Project pickers reuse matching searches. The Record Types and Reminder Policy screens reuse matching HR/Admin record-type results. Project changes invalidate the search used by the Spare Parts worksite picker. Client Certificate Type filters use their own Asset-scoped data. This is a frontend change with no migration.

Run from the repository root of the configured isolated Fedora checkout.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
GO_TEST_RUN='TestTemplateConfiguration|TestCatalogScopeCategory|TestAssetWorkspaceCatalogOrder|TestProjectIdentitySurvivesRenameAndNameReuse|TestMaintenanceInventoryTransactions|TestHRAdminRecordType' \
NEWMAN_COLLECTIONS='tests/regression/api/template-catalog.postman_collection.json tests/regression/api/spare-parts-inventory.postman_collection.json tests/regression/api/hr-admin-product.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/template-catalog.spec.ts ../tests/regression/e2e/spare-parts-inventory.spec.ts ../tests/regression/e2e/hr-admin-product.spec.ts ../tests/regression/e2e/client-asset-certificates.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- The focused [Go catalog](../../ams-server/template_catalog_integration_test.go), [project identity](../../ams-server/project_identity_integration_test.go), and [HR/Admin type rules](../../ams-server/hr_admin_type_rules_integration_test.go) fixtures check IDs, scope placement, search, and updated policy data. Newman covers the same request shapes in the [catalog](./api/template-catalog.postman_collection.json), [inventory](./api/spare-parts-inventory.postman_collection.json), and [HR/Admin](./api/hr-admin-product.postman_collection.json) collections.
- [Catalog Playwright](./e2e/template-catalog.spec.ts) counts matching browser requests during in-app navigation and checks category recovery when the second page fails. [Inventory Playwright](./e2e/spare-parts-inventory.spec.ts) checks project search reuse, renames the project in Client Access, and creates the store under its original ID. [HR/Admin Playwright](./e2e/hr-admin-product.spec.ts) checks reuse and refresh after a record type rename. The [client portal spec](./e2e/client-asset-certificates.spec.ts) checks the existing Asset-scoped filters.

The runner already registers all selected collections and specs in the `maintenance-final` profile.

Fedora VPS run `run.CwFsgh` reported 23 passing Playwright tests and three failures in the new cache checks. The Certificate Type and HR/Admin assertions could run before the debounced search sent a request. The Spare Parts test needed to expand Management to reach Client Access. The checks now wait for the first matching response, verify that the second screen has applied the search, and open the sidebar section as needed.

Rerun the three affected browser specs from the same checkout.

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/template-catalog.spec.ts ../tests/regression/e2e/spare-parts-inventory.spec.ts ../tests/regression/e2e/hr-admin-product.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

Fedora VPS run `run.rUunGU` reported 23 passing Playwright tests and one Spare Parts failure. The renamed project was already visible in the picker when the test timed out waiting for a later response. Client Access can refresh the shared search during the save. The test still counts requests to verify reuse before the rename, then checks the new label, the absence of the old label, and the original Project ID on the saved store.

Rerun the Spare Parts browser spec from the same checkout.

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/spare-parts-inventory.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

Fedora VPS rerun `run.TImKFA` passed all three Spare Parts Playwright tests, including project search reuse and refresh after a rename. The frontend build succeeded. Storage cleanup found zero journaled objects, the isolated database was dropped, and the runner exited 0. The browser-only rerun skipped Go and Newman. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.TImKFA`.

## Maintenance whole-equipment and part selection

Routine plans, Work Orders and Quarantine use the same Component picker. It loads actual parts with `component_kind=NORMAL` and shows the protected equipment certificate record separately when present. Both whole-equipment options submit the same machine target. The API continues to accept the protected record ID from older callers.

Run from the repository root of the configured isolated Fedora checkout.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
GO_TEST_RUN='TestMaintenanceTargetPickerContract|TestMaintenanceComponentAvailability|TestMaintenanceRoutinePlansAndQuarantine' \
NEWMAN_COLLECTIONS='tests/regression/api/routine-maintenance.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/routine-maintenance.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- [Go integration](../../ams-server/maintenance_integration_test.go) checks each target for plan, Work Order and hold creation, including reuse of the whole-machine hold when the protected record ID is submitted.
- [Newman](./api/routine-maintenance.postman_collection.json) verifies filtered component lists and saves plans using the three target payloads. [Playwright](./e2e/routine-maintenance.spec.ts) uses the two labeled whole-equipment options and picks an actual part on the second page, then verifies the saved plan targets.

The existing runner already includes the collection by default and the browser spec in the extended profiles.

Fedora VPS run `run.cRErUs` passed all three selected Go tests with zero failures or skips, the Newman routine maintenance collection, and all five Playwright tests. The frontend build succeeded. Storage cleanup found zero journaled objects, the isolated database was dropped, and the runner exited 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.cRErUs`.

## AMS calendar dates and local event timestamps

AMS Certificate issue and expiry dates and maintenance due dates preserve their saved calendar day. Certificate countdown labels use the Dubai business day. A Certificate stays valid through its expiry date in Dubai and expires when the next Dubai day begins. Work Order event timestamps continue to display in the viewer's local time. This frontend change requires no migration.

Run from the repository root of the configured isolated Fedora checkout.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
GO_TEST_RUN='TestCertificateDubaiMidnight|TestCertificateExpiryDayIgnoresViewerOffset|TestComputeCertificateStatusAtUsesCalendarDates|TestMaintenanceCalendarPlanOpensFromDubaiDate' \
NEWMAN_COLLECTIONS='tests/regression/api/routine-maintenance.postman_collection.json tests/regression/api/client-asset-certificates.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/equipment-showcase.spec.ts ../tests/regression/e2e/routine-maintenance.spec.ts ../tests/regression/e2e/client-asset-certificates.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- [Go Certificate tests](../../ams-server/controllers/certificateController_test.go) cover the Dubai expiry boundary. The [Go maintenance test](../../ams-server/maintenance_integration_test.go) checks that the saved due date agrees with the plan list and Work Order.
- [Maintenance Newman](./api/routine-maintenance.postman_collection.json) and [client Newman](./api/client-asset-certificates.postman_collection.json) check the API date fields. [Equipment Showcase Playwright](./e2e/equipment-showcase.spec.ts) checks Certificate and maintenance dates in Dubai and Los Angeles, including a leap day, and checks that the same Work Order's raised time displays locally. The other browser specs cover the affected maintenance and client flows.

The runner already includes the collections by default and the browser specs in `maintenance-final`.

Fedora VPS run `run.msPYOK` passed all eight selected Go tests with zero failures or skips, both Newman collections, and all ten Playwright tests. The timezone test verified that calendar dates agree in Dubai and Los Angeles and that the same Work Order timestamp displays in local time. The frontend build and cleanup passed, the isolated database was dropped, and the runner exited 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.msPYOK`.

## HR/Admin shared Compliance Record version checks

Renewal, version edits, and Document Number correction use the same active-record and current-version checks inside the record lock. A correction advances the update timestamp while keeping the issued version. An editor opened before the correction must reload. The correction still uses a conditional update in PostgreSQL. No migration is required.

Run from the repository root of the configured isolated Fedora checkout.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
GO_TEST_RUN='TestHRAdminRenewalRejectsStaleVersion|TestHRAdminProductAccessAndComplianceRecordVersionFlow|TestHRAdminComplianceValidationAndArchiveEdges|TestHRAdminPermanentDeletionAndArchiveGuards|TestHRTrainingMatrix' \
NEWMAN_COLLECTIONS='tests/regression/api/hr-admin-product.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- [Go integration](../../ams-server/hr_admin_integration_test.go) verifies that an in-place correction invalidates older timestamps on all three write routes and that rejected writes preserve the current version and history. [Training Matrix Go coverage](../../ams-server/hr_training_matrix_integration_test.go) checks metadata edits, document replacement and reminders.
- [Newman](./api/hr-admin-product.postman_collection.json) checks stale renewals, edits and corrections after an in-place correction, including the correction's `STALE_EDIT` code. [Playwright](./e2e/hr-admin-product.spec.ts) checks that an open renewal form rejects an older timestamp and that reopening shows the corrected number.

The runner already includes the HR/Admin collection and browser spec by default.

Fedora VPS run `run.B9mVHh` passed all six selected Go tests with zero failures or skips, the Newman HR/Admin collection, and all 16 Playwright tests. The stale-renewal test verified that reopening shows the corrected Document Number. Cleanup deleted one journaled storage object and dropped the isolated database. The runner exited 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.B9mVHh`.

## HR/Admin Reminder Policy input

Both editors ignore empty comma-separated entries and retain an explicit `0` as an expiry-day reminder. A blank default policy restores `30, 7, 1`. A blank Record Type override uses the Product's default policy. Existing policy records, scan eligibility and reminder timing keep their current behavior.

Run from the repository root of the configured isolated Fedora checkout.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
GO_TEST_RUN='TestHRAdminReminderPolicyDistinguishesZeroAndFallback|TestHRAdminReminderSchedulerUsesPolicyAndSkipsArchivedSubjects|TestHRAdminNotificationRecipientValidation' \
NEWMAN_COLLECTIONS='tests/regression/api/hr-admin-product.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- [Go integration](../../ams-server/hr_admin_integration_test.go) checks zero, fallback and invalid values on both API routes. [Newman](./api/hr-admin-product.postman_collection.json) checks that both routes preserve numeric zero and that an empty default resets the policy.
- [Playwright](./e2e/hr-admin-product.spec.ts) exercises trailing and repeated commas, whitespace, explicit zero, separator-only input and invalid values in both editors. It also compares the default preview with the saved policy.

The runner already includes the collection and browser spec by default.

Fedora VPS run `run.veEHik` reported 16 passing Playwright tests and one failure. The browser login replaced the setup API session for the same account. The browser now uses its own session to read back the override, and cleanup signs in again to restore the default reminder policy.

Rerun the HR/Admin browser spec from the same checkout.

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

Fedora VPS rerun `run.FwLiEn` passed all 17 HR/Admin Playwright tests, including the Reminder Policy input and cleanup checks. The frontend build succeeded. Storage cleanup found zero journaled objects, the isolated database was dropped, and the runner exited 0. Go and Newman were disabled for this browser-only rerun. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.FwLiEn`.

## Shared HR/Admin renewal eligibility

Migration 82 adds `hr_admin_renewal_candidates`, which selects active renewable records with a current expiry and resolves the effective Reminder Policy. The Renewal Queue, scheduled Expiry Scan and immediate check use this source. The queue still marks exact checkpoints as Due now. At six days left it can show Upcoming while the scan claims the missed seven-day reminder. A legacy empty Product-level policy now resolves to the built-in default in the queue as it already did in the scans.

Apply migration 82 before deploying the updated API. The earlier API can run with migration 82 applied. If rolling the migration back, deploy the earlier API first. The down migration restores the original queue view and drops the new view.

Run from the repository root of the configured isolated Fedora checkout.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
GO_TEST_RUN='TestHRAdminRenewalQueueUsesSchedulerEligibilityRules|TestHRAdminReminderSchedulerUsesPolicyAndSkipsArchivedSubjects|TestHRAdminOverviewExpiryBoundaryAndDirectory|TestHRAdminReminderPolicyDistinguishesZeroAndFallback' \
NEWMAN_COLLECTIONS='tests/regression/api/hr-admin-product.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- [Go integration](../../ams-server/hr_admin_integration_test.go) compares the queue with full and per-record candidates, checks a seven-day catch-up claim across immediate and scheduled runs, and rehearses the migration down and up with populated fixtures. It also checks the fallback for a legacy empty Product policy.
- [Newman](./api/hr-admin-product.postman_collection.json) checks Upcoming at six days while both reminder paths use the seven-day checkpoint. [Playwright](./e2e/hr-admin-product.spec.ts) verifies the Upcoming label for a six-day record with a seven-day policy in the directory across browser time zones.

The runner already includes the collection and browser spec by default.

Fedora VPS run `run.sH07lk` passed all five reported Go tests with zero failures or skips, the Newman HR/Admin collection, and all 17 Playwright tests. Go covered migration 82 down and up with populated fixtures. Cleanup deleted one journaled storage object and dropped the isolated database. The runner exited 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.sH07lk`.

## Notification history, retries and worker registration

Migration 83 adds a nullable original expiry date to Notification Deliveries. AMS and HR/Admin record it when claiming an expiry reminder, including failed configuration checks. Both Scheduler audit APIs return the saved date through `expiry_date`. Older expiry reminders show **Original expiry date unavailable**. Routine Maintenance has no original expiry date. HR/Admin can filter Job audit by Skipped. Scheduler startup registers the existing River workers with the same queues, job kinds and payloads.

Apply migration 83 before deploying the API and frontend. Leave the column in place on application rollback so recorded dates remain available. The down migration drops the column and its stored dates. Retry limits, destination rules and the existing response to a provider accepting a send before database finalization fails are preserved.

Run from the repository root of the configured isolated Fedora checkout.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
GO_TEST_RUN='TestNotificationHistoryKeepsOriginalExpiry|TestNotificationFinalizationReturnsDatabaseFailure|TestNotificationJobContracts|TestNotificationDeliveriesPreserveRiverRetryIdempotency|TestHRAdminQueuedEmailSkipsClearedRecipients|TestCertificateArchiveSkipsQueuedReminders|TestCertificateNotificationSchedulerAudit|TestCertificateNotificationFailureAudit|TestPredeploymentSchedulerCommittedJobs' \
NEWMAN_COLLECTIONS='tests/regression/api/hr-admin-product.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/scheduler-management.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

- [Go history integration](../../ams-server/notification_history_integration_test.go) verifies sent, failed and legacy rows after renewal in both product scopes. [Go worker checks](../../ams-server/utils/notificationJobs_test.go) simulate a database finalization failure for both channels. The selected integration tests also cover duplicate claims, archived Certificates, cleared recipients, and the Skipped filter.
- [Newman](./api/hr-admin-product.postman_collection.json) renews a Compliance Record and checks that its email and ClickUp failure history retains the original expiry. [Playwright](./e2e/scheduler-management.spec.ts) checks the saved date in the Scheduler and the HR/Admin Skipped filter. The runner already includes the collection by default and the browser spec in the extended profiles.

Fedora VPS run `run.cmilOC` reached the HR/Admin Skipped filter check after verifying the original expiry. The test matched both the Status dropdown and the sortable Status header. The updated locator selects the dropdown by its exact accessible name and checks that the filtered API response succeeds.

Rerun the Scheduler browser spec from the same checkout.

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/scheduler-management.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

Fedora VPS rerun `run.ygdnd2` passed the Scheduler Playwright test, including the original expiry display and the HR/Admin Skipped filter. The frontend build and cleanup passed, the isolated database was dropped, and the runner exited 0. Go and Newman were disabled for this browser-only rerun. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.ygdnd2`.

## Single Vite configuration

Development, build, and preview explicitly load `vite.config.ts`. The TypeScript project checks the config without emitting JavaScript or declarations. The isolated runner stages the TypeScript config and calls the same `npm run build` script with its isolated API origin.

Local clean and repeat builds matched all 142 baseline output files byte for byte. A fresh staged workspace built after a locked dependency install, and its bundle contained the isolated API origin. These builds left no JavaScript config or declaration. The resolved proxy, port, and manual chunk settings matched the baseline.

From the repository root in the configured Fedora checkout, run the existing browser session smoke test to verify that the staged frontend builds, starts, and connects to the isolated API.

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/auth-cookie-session.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

Expect the frontend build, Playwright checks, and isolated cleanup to pass. This build-only change has no Go or Newman verification requirement.

Fedora VPS run `run.CfZVfT` built and started the staged frontend, passed all three Playwright cookie-session tests, completed storage cleanup, and dropped the isolated database. The runner exited 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.CfZVfT`.

## Unused frontend code cleanup

The frontend removed the unused Template preview helper, Platform Products request wrapper and its response type, placeholder page, and dashboard chart re-export. The production build matched all 142 baseline files byte for byte. The client asset certificate browser spec now checks that the shared status chart shows the single certificate created by the fixture.

From the configured Fedora checkout root, run the existing Go checks for Platform Products and Template Configuration, plus the template and client asset browser specs.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
GO_TEST_RUN='TestProductUserManagementSessionProducts|TestTemplateConfigurationAndSpinUpRegression' \
E2E_SPECS='../tests/regression/e2e/template-catalog.spec.ts ../tests/regression/e2e/client-asset-certificates.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

The existing Go checks cover the HTTP routes, so this frontend-only cleanup does not require a separate Newman run. The runner already includes both browser specs in its extended profiles.

Fedora VPS run `run.Xrc7nF` built and started the staged frontend, passed six Go tests and all seven Playwright tests, and completed storage cleanup and isolated database teardown. The runner exited 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.Xrc7nF`.

## Unused role guard cleanup

Removed the uncalled `AdminMiddleware`, `StaffMiddleware`, and `ClientMiddleware` definitions. The route registration files and Product Access implementation match the prior revision, and all three Super Admin registrations are still present. The backend passed `go build ./...` locally.

From the configured Fedora checkout root, run the existing Go access checks for product isolation, AMS role changes, the AMS admin route, HR/Admin write permissions, and client project access.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=0 RUN_PLAYWRIGHT=0 RECLAIM_TEST_PORTS=0 \
GO_TEST_RUN='TestAccessAdminRouteAsUser|TestProductUserManagementIsolation|TestProductUserManagementCurrentAMSRole|TestHRAdminProductRolesEnforceWriteArchiveAndConfigurationAccess|TestProjectIdentitySurvivesRenameAndNameReuse' \
bash tests/regression/run-vps-isolated-tests.sh
```

These checks exercise the live routes directly. The runner and existing Newman and Playwright coverage need no updates for this deletion.

Fedora VPS run `run.hvVJBl` verified the isolated admin login and passed all six Go tests with no failures or skips. Cleanup deleted one journaled storage object and dropped the isolated database. The runner exited 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.hvVJBl`.

## Unused SQL query cleanup

Removed 14 read queries and three write queries that had no repository callers. Regenerated the Go methods with sqlc 1.30.0. The diff contains only deletions in the SQL sources and generated query code. All remaining query definitions and generated declarations match the prior revision. No migration is required. `sqlc generate`, `sqlc compile`, and `go build ./...` passed locally.

From the configured Fedora checkout root, run the existing Go checks for template configuration and catalog order, certificate renewal and signer eligibility, Scheduler history, and product and project access.

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=0 RUN_PLAYWRIGHT=0 RECLAIM_TEST_PORTS=0 \
GO_TEST_RUN='^Test(TemplateConfigurationAndSpinUpRegression|AssetWorkspaceCatalogOrder|GeneratedRenewalBaselinePreservesExternalDocumentsAndHistory|GeneratedRenewalSignerEligibilityRevalidatesCategoryStatusAndOwnership|CertificateNotificationSchedulerAudit|ProductUserManagementSessionProducts|ProjectIdentitySurvivesRenameAndNameReuse)$' \
bash tests/regression/run-vps-isolated-tests.sh
```

The existing Go checks exercise the affected query packages through their live callers. The runner and existing Newman and Playwright coverage need no updates for these deletions.

Fedora VPS run `run.eNcwsa` verified the isolated admin login and passed all 12 Go tests with no failures or skips. Cleanup deleted three journaled storage objects and dropped the isolated database. The runner exited 0. Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.eNcwsa`.

## Full architecture branch regression

Fedora VPS run `run.WsFqqg` passed the full `maintenance-final` profile on `ams-ica`. Go passed 317 tests with zero failures or skips. Newman passed. Playwright passed all 62 tests in 13.3 minutes. Cleanup deleted 79 journaled storage objects and dropped `ams_e2e_20261228114934`. The runner exited 0.

Evidence is in `/home/pms/ams-testing/asset-management-system/.vps-test-run/run.WsFqqg`. The same directory contains `certificate-latency-summary.json` with the Browser and Newman request timings for completed successful certificate requests, excluding controlled faults.
