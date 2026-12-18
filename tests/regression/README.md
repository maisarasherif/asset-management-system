# AMS Regression Suite

This folder keeps the maintained regression assets together:

- `api/` contains Newman/Postman API collections.
- `e2e/` contains Playwright browser/API specs.
- `fixtures/` contains files used by regression collections.
- `support/` contains local helper servers and targeted runner scripts.
- [TESTING_GUIDE.md](./TESTING_GUIDE.md) is the single authoritative guide for Go regression, Newman, and Playwright, including remote Fedora setup and local diagnosis.
- `ISOLATED_TESTING_GUIDE.md` and `FEDORA_STAGING_TESTING_GUIDE.md` are redirects kept for existing links.

Together they cover auth/session handling, user permissions, catalog/template CRUD, assets/components/certificates, uploads/reporting, routine maintenance, client portal access, single-asset equipment, admin/client-access screens, competencies, equipment types, scheduler audit APIs, HR/Admin product workflows, and whole-app route health.

Every new or changed feature must create or update its dedicated Go, Newman, and Playwright test files. Review/update the isolated runner for registration, fixtures, configuration, gates, and cleanup where applicable. Shared smoke suites supplement feature-specific coverage. See the authoritative guide for the feature-step testing and reporting requirements.

## Collections

```text
system-api-smoke.postman_collection.json
admin-surface-regression.postman_collection.json
routine-maintenance.postman_collection.json
spare-parts-inventory.postman_collection.json
shared-work-orders.postman_collection.json
ams-overview.postman_collection.json
template-catalog.postman_collection.json
client-asset-certificates.postman_collection.json
single-asset-equipment.postman_collection.json
equipment-showcase.postman_collection.json
hr-admin-product.postman_collection.json
generated-renewal-certificates.postman_collection.json
fixtures/sample-certificate.pdf
fixtures/oversize-certificate.pdf
```

Do not add old manual or legacy collections to the automated VPS suite until they are checked against the current API contract.

Newman reads the tracked 11 MiB fixture `fixtures/oversize-certificate.pdf` to verify that certificate uploads over 10 MB are rejected.

## Run Via Isolated VPS Runner

From the repository root:

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
bash tests/regression/run-vps-isolated-tests.sh
```

API-only:

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=1 RUN_PLAYWRIGHT=0 RECLAIM_TEST_PORTS=0 \
bash tests/regression/run-vps-isolated-tests.sh
```

One collection:

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=1 RUN_PLAYWRIGHT=0 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS="tests/regression/api/system-api-smoke.postman_collection.json" \
bash tests/regression/run-vps-isolated-tests.sh
```

By default, the isolated runner includes the HR/Admin and generated-renewal collections/specs. The latter cover atomic external renewal, own ADMIN signing profiles, SUPER_ADMIN competent-person signature management, admin category assignment, generated signing/issuance and combined generated/external/Legacy history. Override `NEWMAN_COLLECTIONS` or `E2E_SPECS` for focused feature-step verification or diagnosis.

The HR/Admin suites include the training matrix, document numbers on issued versions, and PDF and Excel export checks. [Focused and broader test commands](./TESTING_GUIDE.md#hr-training-and-compliance-matrix)

For the generated certificate **Step 8 final gate**, select `E2E_PROFILE=certificates-final`. This runs the maintained Newman collections and expands browser coverage to 12 specs, including password recovery. Clear earlier focused overrides so they cannot restrict this run:

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='' E2E_SPECS='' E2E_PROFILE=certificates-final \
bash tests/regression/run-vps-isolated-tests.sh
```

Run as `ams_test_runner` from the Fedora repository root after reviewing/publishing and synchronizing the changes yourself. See [Step 8 in the authoritative guide](./TESTING_GUIDE.md#step-8-final-certificate-regression-and-timing-evidence) for the three supplemental certificate mock cases, timing artifacts and final PDF review. Default selections include twelve collections and three browser specs; explicit `E2E_SPECS` takes precedence over the profile. The wider profile is opt-in to keep normal step runs focused.

Step 8 also synchronizes the preview panel after recovery or abandonment from history, clearing obsolete review/error controls. Dedicated Go and Newman status cases and the real-stack recovery journey cover this behavior. The feature collection has 396 requests and the dedicated spec has four journeys. Successful runs retain `certificate-latency-summary.json` with observed preview/issuance/upload/retry durations; browser timing files are attached to the report. Controlled faults are excluded, and no latency threshold is imposed. Static/build checks passed; **Step 8 live regression, measured timings and final PDF review are pending**. Shared Go/API/whole-app baselines need no edits for this UI status change and are included in the final gate. Changes remain uncommitted/unpushed.

For central maintenance, use the `maintenance-final` profile for the broader gate and enable `VERIFY_MAINTENANCE_UPGRADE=1` to rehearse the populated `000056` upgrade. The focused command, fixture checks, and release criteria are in the authoritative guide. [Central maintenance verification](./TESTING_GUIDE.md#central-maintenance-and-spare-parts-verification)

The maintenance-final profile also runs the AMS Overview browser tests. [AMS Overview commands and results](./TESTING_GUIDE.md#ams-overview)

Equipment Showcase is covered by its dedicated Go, Newman, and Playwright suites. The browser spec is included in `maintenance-final`. [Equipment Showcase verification](./TESTING_GUIDE.md#equipment-showcase)

Dashboard workspace routing and the diving component workspace are also included in `maintenance-final`. [Focused workspace verification](./TESTING_GUIDE.md#dashboard-routing-and-diving-component-workspace-follow-up)

Go regression is off unless enabled; the full command above enables it explicitly. The runner isolates PostgreSQL and journals uniquely prefixed test uploads in the configured R2 bucket. Cleanup removes only that run's recorded objects and fails the run if deletion fails. Use approved storage configuration; for generated certificates the user authorized the existing configured bucket and will run the suites on their VPS. Clean up only test-created objects. See the authoritative guide for defaults, feature-step handoffs, reporting, and cleanup.

The runner injects:

```text
baseUrl
adminEmail
adminPassword
```

from the isolated API and `ams-server/.env`, so separate Postman environment files are not required for the automated VPS flow.

Steps 1 and 2 passed all three layers on the user's Fedora VPS. Step 2 recorded 120 Go passes and a Newman pass in run.Gl9Onp; the browser correction passed both focused tests in run.3JTPvP, with 3 journaled objects deleted, the database dropped, and exit 0. Step 3 extends these suites with competent-person signing images, super-admin category assignment/clearing, role and field bypasses, restricted/unrestricted signer lists, status changes after selection, and controlled overlapping/revoked-manager uploads. Step 3 used 194 collection requests and 3 real-stack browser tests; Step 4 extends them to 234 requests and the same 3 browser journeys, described below. Step 3 passed its live gate across run.U0sx6o (124 Go passes, no failures/skips; Newman passed) and run.PMeaRd (all 3 focused Playwright tests passed in 56.7s; 9 journaled objects deleted; database dropped; exit 0). Go/Newman were intentionally not rerun for the browser-only correction.

Run the growing feature suites after each slice, as the configured test OS account (use `ams_test_runner` for peer authentication on the current VPS):

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/generated-renewal-certificates.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/generated-renewal-certificates.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

The collection/spec are already registered, Go discovers the new tests, static image fixtures are committed, the existing oversize fixture is reused, and account/competent-person signature writes use the same scoped object journal. The shared Go database reset includes the new signing-profile table. Shared smoke and whole-app files remain supplementary and unchanged. At the user's request, the runner and Playwright config restore automatic HTML report hosting on failure (`PLAYWRIGHT_HTML_OPEN=on-failure`). Inspect the report on localhost:9323 using your existing VPS port forwarding, then press Ctrl+C to stop hosting and allow cleanup; that interruption can produce exit 130. Successful runs finish normally. Run logs, reports, and cleanup evidence remain in the printed `.vps-test-run/run.<suffix>/` directory. See the guide for journal cleanup retry and reporting. Codex leaves each step uncommitted and unpushed; review, commit, and push it yourself before updating the VPS checkout.

First Step 3 run.XDW6be recorded 123 Go passes and one eligibility-test failure; API/browser stages did not run, while storage/database cleanup passed. The fixtures incorrectly used an unsupported certificate PATCH field. The corrected three-layer suites create restricted and unrestricted certificates with the supported POST contract, verify their saved rules, and compare permitted versus rejected selections across both records. Run.U0sx6o then recorded 124 Go passes, no failures/skips, and Newman passed. Playwright had 2 passes and 1 failure because a Cloudscape dropdown label matched its button, dialog, and listbox. Storage cleanup deleted 23 journaled objects and the database was dropped, with exit 1. The focused spec now intersects dropdown labels with the button role, preserving strict uniqueness without selecting hidden internals. Go/Newman files and shared suites need no changes for this browser-locator/report fix. The browser-only correction was verified using the focused command below; Step 3 is now complete across the recorded runs:

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/generated-renewal-certificates.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

The later focused browser rerun recorded 2 passes and a 120-second SUPER_ADMIN timeout, reported in cleanup. The supplied snapshot and source place the stall at a Sign out button lookup on the certificate page: its sidebar sign-out action is a menuitem inside a closed menu. The spec now visits Account before using its visible Sign out button, limits that click to 10 seconds, and records bounded cleanup failures without replacing the original error. Automatic failure-report hosting remains enabled. Rerun the same focused Playwright command after reviewing/publishing this test-only correction; the latest run's cleanup summary was not supplied. Go/Newman and shared suites need no changes, and the runner needs no additional change for this correction.


## Generated examination PDF preview (Step 4)

The original Step 4 template passed its automated VPS gate in run.xlboab and Codex visual review of the supplied PDFs. The user subsequently requested tighter logo-to-header-line spacing and then proportional upward movement of the title and body; template v3 passed the latest VPS gate and the user approved the layout. Step 4 is complete. The generated signer panel now previews the examination PDF with automatic record details, renewal dates, optional remarks/measurements, saved private signature, and an XX sequence. Cancel, edits, reload, navigation, signer changes, and 30-minute expiry discard the in-memory review. Preview creates no DB/R2 draft, current certificate renewal, upload history, or number allocation.

The first Step 4 VPS run (run.rftUWC) had 145 Go passes and 1 fixture failure; Newman and Playwright did not run. Storage cleanup and database removal passed. The Go fixture incorrectly used VIEWER as users.role; it now grants HR_ADMIN VIEWER product access to a valid USER and checks that preparation and validation remain forbidden. The next run below passed that corrected Go fixture; authorization behavior and the runner are unchanged.

The next run (run.SROvan) passed all 146 Go tests, then Newman stopped at preview request 175 with a 500 caused by a 16-bit signature PNG; Playwright did not run. Cleanup deleted 19 journaled objects and dropped the database; exit 1. JPEG/PNG uploads now normalize to 8-bit PNGs, and rendering converts older 16-bit versions in memory without overwriting their stored bytes/hash. All three dedicated files add JPEG bit-depth checks; Go also covers legacy PDF embedding, transparency, and bounds. Counts remain 234 Newman requests and 3 browser journeys; the runner and shared files need no changes. Rerun all three layers and review the retained PDFs before Step 5.

The corrected run.xlboab passed all 148 Go tests (0 failed/skipped), Newman, and Playwright. Cleanup deleted 28 journaled objects and dropped ams_e2e_20261003215237; exit 0. Results were supplied by the user on 4 October 2026. Detailed Newman/browser counts and timings were not supplied. The automated Step 4 gate is satisfied. On 4 October 2026, Codex reviewed the supplied ordinary PDF (1 A4 page) and long PDF (3 A4 pages); both match the already-approved layout, with no clipping or overlap and the signer block kept together. The user then requested a header-line spacing refinement; that refinement is now verified by run.x5jllI below. At that gate Step 5 had not started; its current delivery status follows below. No further suite execution is required just to record the pass.

The dedicated Go integration file and new certificateissuance/preview_test.go cover token/source/role security, real R2 signature reads, no side effects, renderer failures, Unicode/transparency/pagination, and no-expiry tests. The feature collection now has 234 requests; the same 3 browser tests include real preview/review/cancel/refresh/reload/expiry and ADMIN ownership workflows. Shared Go regression setup, API smoke, and whole-app specs need no changes because existing contracts remain compatible and dedicated files cover the new behavior.

The header refinement changes only the line beneath the logo: 10-point gap on every page, preserving logo/title/body/footer positions. Template pms-examination-a4-v2 requires refresh of signed v1 previews. Dedicated Go coverage checks genuine old-token rejection; Newman/Playwright check fresh v2 snapshots. The runner and shared suites remain compatible and unchanged. Rerun the full focused command and review updated PDF attachments; run.xlboab verified the earlier template, not this refinement.

The user supplied v2 PDFs and confirmed the line spacing, then requested proportional title/body movement. Template pms-examination-a4-v3 anchors title, number, and body to the header line, moving them up about 24.3 points/8.6 mm with internal gaps preserved. The footer stays at the bottom; signer-fit checks use the actual body start. Dedicated Go tests reject signed v1/v2 layouts; Newman/Playwright require fresh v3 snapshots. No runner/shared-suite changes are needed. Latest user-run evidence, received 4 October 2026: run.x5jllI passed 150 Go tests with 0 failures and 0 skips; Newman passed; Playwright passed. Storage cleanup deleted 28 journaled objects and database cleanup dropped ams_e2e_20261004090226; exit status 0. The user confirmed the updated PDF layout is satisfactory. This completes Step 4, including template pms-examination-a4-v3 automated verification and user layout approval. Detailed Newman/Playwright counts and timings were not supplied. That completed gate authorized Step 5; its current delivery status follows below. No additional suite run is required solely to record this evidence. Changes remain uncommitted and unpushed for the user to review.

For future focused reruns, use the full three-layer command above, with RUN_GO_REGRESSION=1 and RUN_NEWMAN=1 as well as Playwright. The runner adds only AMS_CERTIFICATE_PREVIEW_EVIDENCE_DIR to retain ordinary/long PDFs under the printed run directory's pdf-previews/ folder. Playwright also attaches both examples to its report. Automatic failure-report hosting remains enabled. Inspect the successful run.x5jllI attachments with npx playwright show-report <absolute-run-directory>/playwright-report from ams-frontend-cloudscape as ams_test_runner. Check the approved layout, XX numbering, automatic validity/date labels, optional text/line breaks, Unicode, proportions/transparency, removed printed fields, company/website footer, and long-text pagination. Details and exact commands are in TESTING_GUIDE.md. The latest v3 automated gate, cleanup, and user layout review passed; Step 4 is complete. Current Step 5 delivery follows below.

## Approved generated issuance (Step 5)

Prepared on 4 October 2026; **Step 5 is verified** across the first run's 161 Go passes, run.fTsdAI's Newman/Playwright passes, and Codex's review of all six supplied PDF attachments on 4 October. Step 4's 150 Go passes are historical evidence, not a Step 5 result. Review confirmation now saves an immutable approval, allocates the component/issue-date number once, renders/stores/verifies a private PDF, and atomically publishes its file/dates/status. Certificate detail shows saved issuance history and completed document links. Duplicate approval retains its number; failed or stale publication preserves the current certificate. The approved v3 layout is unchanged.

Migration 000052 adds approvals, counters, immutable content guards, processing leases, and a certificate update version fence. SQLC was regenerated. Shared Go regression reset includes the new tables; shared API smoke and whole-app browser flows remain compatible and need no edits. The runner was reviewed and needs no change: migration execution, automatic feature discovery/registration, storage journaling/cleanup, retained PDF evidence, and automatic failure-report hosting already cover this slice.

Dedicated Go coverage adds approval/concurrency/fault/publication/integrity/R2/history checks and approved-token validation. The maintained Newman feature collection has **270 requests**; the browser spec retains **3 journeys**, expanded to approve as both admin types and retrieve preserved PDFs. Local Go build/vet and compile-only checks, frontend build/typecheck/focused lint, strict browser-spec typechecking/discovery, JSON/SDK validation and 273 embedded-script syntax checks, Bash syntax, and diff whitespace passed. Codex did not execute live test bodies, render certificates, or call R2.

After reviewing, committing, and pushing yourself, synchronize that exact certgen change to the VPS and run as ams_test_runner:

```bash
cd /home/pms/ams-testing/asset-management-system
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 NEWMAN_COLLECTIONS='tests/regression/api/generated-renewal-certificates.postman_collection.json' E2E_SPECS='../tests/regression/e2e/generated-renewal-certificates.spec.ts' bash tests/regression/run-vps-isolated-tests.sh
```

Return the Go pass/fail/skip summary, Newman/Playwright summaries, cleanup, exit status and run ID. Compare preview/final PDFs in the report: XX should become the allocated sequence while approved details/signature/layout remain consistent. Go additionally retains pdf-previews/approved-examination-preview.pdf and pdf-previews/issued-examination.pdf; Playwright attaches own-ADMIN and competent-person preview/final pairs. Use the installed project Playwright binary as the test account to view a successful report. See the [Step 5 testing instructions](TESTING_GUIDE.md#step-5-approved-generated-issuance). External/Legacy history integration and recovery/abandon controls remain later steps; do not advance until this gate passes.

First Step 5 VPS result, received 4 October 2026: **161 Go passes, 0 failures/skips**. Newman stopped at request 228 because the new anonymous issuance request retained a previous login cookie (`noauth` disables bearer auth but not the cookie jar), producing 403 instead of the expected 401. Playwright did not run. Storage cleanup deleted 24 journaled objects; database ams_e2e_20261004100656 was dropped; exit 1. The three new anonymous approval/history/document requests now set protocolProfileBehavior.disableCookies=true, matching earlier anonymous cases. The expected 401 assertions remain. Only the Newman fixture changed; Go/Playwright, shared suites, and the runner need no edits. Rerun Newman and Playwright with RUN_GO_REGRESSION=0; retain the successful Go evidence. Step 5 remains pending until both layers and PDF review pass.

Follow-up evidence received 4 October 2026: run.fTsdAI passed Newman and Playwright; Go was intentionally not rerun after the Newman-only correction. Cleanup deleted 25 journaled objects and dropped ams_e2e_20261004103418; exit 0. Together with the earlier 161 Go passes (0 failures/skips), this satisfies Step 5's automated gate and verifies the anonymous-request correction. Detailed Newman/Playwright counts and timings were not supplied. No additional suite execution is needed solely to record these results. Preview/final PDF review is the remaining Step 5 gate; Step 6 has not started.

PDF review completed 4 October 2026: the user supplied all six run.fTsdAI attachments. Codex rendered and visually inspected all eight pages, extracted text and compared both preview/final pairs. The only text/pixel differences within each pair are the document-number line: PMS-CE-261004-002-MS1-XX becomes -01 for own ADMIN and -02 for the competent person. Signature/logo streams and placements match; dates, approved text, layout and footer remain consistent. The ordinary preview fits one A4 page; the long preview retains all 60 observations across three pages and keeps the signer block together on page 3. No clipping or overlap was observed. A minor existing cosmetic detail remains: page 3 has an empty REMARKS (continued) heading before measurements. It does not affect completeness or issuance and no renderer change was made. Step 5 is verified; Step 6 is ready but not started. Documentation-only changes remain uncommitted and unpushed; no additional suite run is required.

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

## Step 8 broad-run browser correction — 5 October 2026

run.47x15g passed 193 Go tests (0 failures/skips), Newman and all four dedicated certificate journeys; the wider browser run reported 10 passes/8 failures in 8.3m. Scoped cleanup deleted 74 objects and dropped the database; exit 130 followed stopping the failed report. run.5mSUXv separately passed all three supplemental certificate mocks in 14.9s, with cleanup and exit 0.

Seven broader specs now use current labels/source selection, a stateful expiry mock, real project prerequisites and the current browser login token for API checks/cleanup. Cleanup errors preserve the original failure. Production behavior and the dedicated Go/Newman/certificate files are unchanged. Shared whole-app upload coverage is updated; shared Go/API smoke need no edits. The runner was reviewed and needs no changes. Strict TypeScript, 18-test discovery, Bash syntax and diff whitespace passed; no live suites were run by Codex. Changes remain uncommitted/unpushed.

Rerun only the complete browser profile, keeping all 18 tests together:

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='' E2E_PROFILE=certificates-final \
bash tests/regression/run-vps-isolated-tests.sh
```

The passed Go/Newman/supplemental evidence remains valid. Step 8 remains pending the broader browser rerun, measured timings and final PDF review. See the authoritative guide's latest Step 8 entry for causes, retained evidence and the command to summarize original run.47x15g timing artifacts without rerunning requests. Suggested commit: `test(regression): repair final certificate gate fixtures and selectors`.

### Step 8 second browser gate — HR/Admin date fixture

The latest full profile reports **17 of 18 passed (4.2m)**, including all four certificate journeys and every previously corrected case. The remaining HR/Admin overview fixture used UTC today while the backend uses Asia/Dubai calendar dates, producing 44 days remaining and Upcoming after Dubai midnight. The fixture now uses Dubai today and one shared issue/expiry reference; assertions require its own row to show 45 days, its policy and Due now. No production changes are needed. The supplied output has no run path, cleanup summary or exit status.

Strict TypeScript, discovery of both HR/Admin cases, runner Bash syntax and diff whitespace checks passed. The runner and dedicated/shared Go/API/certificate browser baselines need no edits for this fixture-only correction. Retain the previous Go/Newman/supplemental passes and the other 17 browser passes. After publishing/updating the VPS yourself, rerun both HR/Admin cases as ams_test_runner:

```bash
RUN_GO_REGRESSION=0 RUN_NEWMAN=0 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
E2E_SPECS='../tests/regression/e2e/hr-admin-product.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

Return the results, cleanup/exit summary and evidence path. Step 8 still requires this live correction, timings and final PDF feedback. No live tests, commits, pushes or VPS synchronization were performed by Codex. Suggested commit: `test(hr-admin): align overview expiry fixtures with Dubai dates`.

### Step 8 automated coverage verified — run.VEpZ2d

Both HR/Admin cases passed in 1.0m (ADMIN 33.5s, USER/VIEWER 24.4s), confirming the date fixture fix. Storage cleanup deleted 0 objects, database ams_e2e_20261004205021 was dropped, and exit status was 0. Go/Newman were not rerun. Together with the preceding 17-of-18 profile, all 18 selected browser cases now have passing evidence across runs. Retain run.47x15g's 193 Go passes/Newman pass and run.5mSUXv's three supplemental mock passes. This does not claim a single all-green broad invocation; the 17-of-18 run's path/cleanup/exit summary remains unavailable.

Step 8 still awaits existing-artifact timing results and final PDF feedback. No additional regression rerun is needed solely for this evidence update. Dedicated/shared test files and the runner remain unchanged; the authoritative guide contains the timing command and full evidence. UTC policy changes have only been assessed. No live suites, commits/pushes or VPS synchronization were performed by Codex. Suggested documentation commit: `docs(certificates): record passing final regression coverage`.

### Step 8 timing evidence received — run.47x15g

The user supplied the retained artifact summary: 46 successful request samples across browser (17) and Newman (29), covering preview, generated issuance, external renewal and retry in both layers. Browser p50/p95 milliseconds: preview 202/233, issuance 808/836, external renewal 602/651, retry 547/781. Newman: preview 186/258, issuance 731/863, external renewal 587/715, retry 183/710. The overall observed maximum is 863ms. Controlled faults are excluded; retries include completed idempotent retries. These small functional-run samples are not a load benchmark or acceptance threshold. Full counts/maxima and provenance are in the authoritative guide; artifact is `.vps-test-run/run.47x15g/certificate-latency-summary.json`.

Automated coverage and timing evidence are now verified; only final PDF feedback remains before completing Step 8. No extra regression rerun is needed solely to record this evidence. This update is documentation only: dedicated/shared test files and runner need no changes. No live suites, commits/pushes or VPS synchronization were performed by Codex. Suggested commit: `docs(certificates): record final regression and latency evidence`.

### Step 8 visual review — current local examples

Codex rendered and inspected all eight pages of six existing Downloads samples (five one-page ordinary/own/competent previews/issued documents and a three-page long preview). Layout, Unicode, dates/validity, signer images and footer appear consistent with the approved template. Both preview/issued pairs match in extracted text except allocated number and have identical embedded image streams/positions. The older long sample has an empty Remarks (continued) heading on page 3 from its final blank paragraph; all 60 nonempty remarks remain present. These are earlier 4 October downloads, not asserted to be final-run artifacts. The recovered PDF is not available locally. Final review requires the passing report's recovered-issued-examination.pdf and latest examination-preview-long.pdf; other pairs only if changed. No renderer/layout/tests/runner change was made. Step 8 remains open for that review; full evidence is in the authoritative guide.

### Step 8 remaining PDFs inspected

The user supplied 1examination-preview-long.pdf and recovered-issued-examination.pdf; all four pages were rendered and visually inspected on 5 October 2026. The recovered certificate is satisfactory, with allocated number PMS-CE-261004-002-R1-01, original organization/approved remarks, clear signature and approved footer. The new long preview preserves all 60 remarks, measurements and signer block, but confirms the cosmetic empty Remarks (continued) label on page 3 from a terminal blank paragraph. No clipping, overlap or data loss was found. Full document hashes/findings are in the authoritative guide; attachment run provenance was not supplied. All required PDF examples have now been inspected; only the cosmetic finding's disposition and final sign-off remain open. No source/template/test/runner changes or live suites were made; nothing committed/pushed. Prior automated/timing evidence remains valid.


### Step 8 empty-heading fix prepared — 5 October 2026

PDF fields now ignore trailing whitespace-only lines during rendering, preventing an empty Remarks (continued) heading on the last page while preserving interior paragraph breaks and approved snapshot text. Dedicated Go renderer/integration, Newman (400 requests) and Playwright (four journeys) coverage now compares padded and unpadded long previews and validates the padded review token. The browser report retains the corrected examination-preview-long.pdf. Compile-only/vet, strict TypeScript, discovery, collection/script parsing, Bash syntax and diff checks passed; live test bodies were not executed. Shared regression baselines and runner were reviewed and need no edits; failed-report hosting and scoped cleanup remain enabled.

After reviewing/publishing/updating the VPS yourself, run as ams_test_runner:

```bash
RUN_GO_REGRESSION=1 RUN_NEWMAN=1 RUN_PLAYWRIGHT=1 RECLAIM_TEST_PORTS=0 \
NEWMAN_COLLECTIONS='tests/regression/api/generated-renewal-certificates.postman_collection.json' \
E2E_SPECS='../tests/regression/e2e/generated-renewal-certificates.spec.ts' \
bash tests/regression/run-vps-isolated-tests.sh
```

Return the results/cleanup/exit/evidence path and updated long PDF for visual verification. Prior passing regression/timing evidence remains recorded; Step 8 awaits this renderer correction's focused live verification and final sign-off. Nothing committed/pushed. Suggested commit: `fix(certificates): prevent empty PDF continuation headings`.


### Step 8 complete — run.yNbzjh, 5 October 2026

The final empty-heading fix passed **194 Go tests, 0 failures/skips; Newman; all four dedicated browser journeys in 2.2m**. Storage cleanup deleted 73 objects, database ams_e2e_20261004214142 was dropped, exit 0. Evidence: `.vps-test-run/run.yNbzjh`. Timing summary contains 50 successful samples across both layers/all four operations; previews have browser/Newman p50 189/182ms, generated issuance 647/656ms, and the largest observed successful duration is a 919ms browser retry. These are functional timings, not a load benchmark. Detailed counts/percentiles are in the authoritative guide.

The updated examination-preview-long.pdf was rendered and all three pages inspected. All 60 remarks remain (17 + 43); page 3 starts with Measurements without the empty Remarks (continued) heading, followed by the readable signer/signature block. Header/footer/numbering remain consistent, with no clipping/overlap/out-of-page text. The guide records the supplied document's path and hash. All eight implementation steps and agreed verification are complete, retaining prior combined broader-browser/supplemental and own/competent/recovered PDF evidence. No additional rerun or attachment is required solely for this evidence update; deployment/merge is not claimed.

Dedicated Go/Newman/Playwright files, shared Go/system API/whole-app baselines and the runner need no further edits. The runner already registers the dedicated suites and preserves reports/scoped cleanup. Codex performed PDF inspection and documentation updates only, with no live suites, commit/push or VPS synchronization. Suggested documentation commit: `docs(certificates): mark final regression and PDF review complete`.

### Post-deployment date spacing fixes — 6 October 2026

The generated preview form now uses an accessible fieldset name without the leaking legend, with Cloudscape spacing between dates and optional fields. The competent-person PDF outline includes 10 points below the complete date cell, including wrapped signer names/organizations. Existing stored certificates remain unchanged. Dedicated renderer Go, Newman and Playwright coverage was updated; the shared baselines and runner require no edits because no API/persistence contract changed and the focused suites are already registered.

Compile-only Go, app/spec TypeScript, collection/embedded script parsing and whitespace checks passed during preparation. The user completed the isolated Fedora verification on 7 October 2026: **199 Go passed, 0 failed/skipped; Newman; all four Playwright journeys; storage cleanup passed, database dropped, exit 0.** Evidence: `.vps-test-run/run.RppPlY`. Both supplied PDF previews were rendered and all four pages inspected; the wrapped organization/date has clear bottom padding (13.31pt baseline-to-border), all 60 long remarks remain (17 + 43), and no clipping/overlap or empty continuation heading was found. The guide records file hashes and timing details. Both visual fixes are verified and ready for normal `ams deploy`, with no new migrations. Codex inspected PDFs and recorded evidence only; no live suites, commit/push or production deployment were performed. Dedicated/shared tests and the runner require no further edits or rerun for this evidence update. Suggested evidence commit: `docs(certificates): record verified date spacing fixes`.
