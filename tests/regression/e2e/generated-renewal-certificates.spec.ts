import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Page, type Request as BrowserRequest, type Response, type Route } from "@playwright/test";
import { requestMaintenance, signInForMaintenance } from "../support/maintenance-playwright";

const api = process.env.PLAYWRIGHT_API_BASE_URL || "http://127.0.0.1:18082/v1";
const pdf = readFileSync(resolve(__dirname, "../fixtures/sample-certificate.pdf"));
const signaturePNG = readFileSync(resolve(__dirname, "../fixtures/signature-sample.png"));
const signatureJPEG = readFileSync(resolve(__dirname, "../fixtures/signature-replacement.jpg"));

type CertificateTiming = { operation: string; status: number; duration_ms: number; controlled_fault: boolean; state: string };
const browserTimings = new WeakMap<Page, { samples: CertificateTiming[]; pending: Promise<void>[]; controlledFaultRequests: WeakSet<BrowserRequest>; listener: (response: Response) => void }>();
test.beforeEach(({ page }) => {
  const samples: CertificateTiming[] = [], pending: Promise<void>[] = [];
  const controlledFaultRequests = new WeakSet<BrowserRequest>();
  const listener = (response: Response) => {
    const request = response.request();
    if (request.method() !== "POST" || !response.url().startsWith(`${api}/certificate/`)) return;
    const operation = new URL(response.url()).pathname.match(/\/(generated-preview|generated-issuance|external-renewal|retry|abandon|cleanup)$/)?.[1];
    if (!operation) return;
    pending.push((async () => {
      if (await response.finished()) return;
      const timing = request.timing();
      if (timing.responseEnd < 0) return;
      const body: unknown = await response.json();
      const state = typeof body === "object" && body !== null && "state" in body && typeof body.state === "string" ? body.state : "";
      samples.push({ operation, status: response.status(), duration_ms: Math.round(timing.responseEnd), controlled_fault: controlledFaultRequests.has(request) || Boolean(request.headers()["x-ams-issuance-test-fault"]), state });
    })().catch(() => { /* Failed requests remain in the trace; they are not latency samples. */ }));
  };
  browserTimings.set(page, { samples, pending, controlledFaultRequests, listener }); page.on("response", listener);
});
test.afterEach(async ({ page }, testInfo) => {
  const timings = browserTimings.get(page); if (!timings) return;
  page.off("response", timings.listener); await Promise.all(timings.pending); browserTimings.delete(page);
  if (!timings.samples.length) return;
  const path = process.env.PLAYWRIGHT_CERTIFICATE_TIMING_DIR
    ? resolve(process.env.PLAYWRIGHT_CERTIFICATE_TIMING_DIR, `${testInfo.testId.replace(/[^a-zA-Z0-9_-]/g, "_")}-${testInfo.retry}.json`)
    : testInfo.outputPath("certificate-request-timings.json");
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ test: testInfo.title, samples: timings.samples }, null, 2));
  await testInfo.attach("certificate-request-timings.json", { path, contentType: "application/json" });
});

// Prerequisites belong to this spec, independent of whole-app fixtures.
test("saved approvals recover through history without replacing approved details or completed documents", async ({ page, request }) => {
  test.setTimeout(240_000);
  const rootEmail = process.env.PLAYWRIGHT_ADMIN_EMAIL!;
  const rootPassword = process.env.PLAYWRIGHT_ADMIN_PASSWORD!;
  const faultToken = process.env.PLAYWRIGHT_ISSUANCE_FAULT_TOKEN!;
  expect(faultToken, "isolated runner recovery fault token").toBeTruthy();
  expect(process.env.AMS_TEST_STORAGE_PREFIX).toBeTruthy();
  const suffix = `recovery-${Date.now()}`;
  const cleanup: string[] = [];
  let failed = false;
  const login = async (email: string, password: string) => {
    await page.goto("/login"); await page.getByLabel("Email", { exact: true }).fill(email); await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click(); await expect(page).toHaveURL(/\/dashboard$/);
  };
  const logout = async () => { await page.goto("/account"); await page.getByRole("button", { name: "Sign out", exact: true }).click({ timeout: 10_000 }); await expect(page).toHaveURL(/\/login$/); };
  const post = async (path: string, data: unknown) => { const r = await page.request.post(`${api}${path}`, { data }); expect(r.status(), await r.text()).toBe(201); return r.json(); };
  const faultHeaders = (mode: string) => ({ "X-AMS-Issuance-Test-Token": faultToken, "X-AMS-Issuance-Test-Fault": mode });
  const continueWithFault = (route: Route, mode: string) => {
    browserTimings.get(page)?.controlledFaultRequests.add(route.request());
    return route.continue({ headers: { ...route.request().headers(), ...faultHeaders(mode) } });
  };
  try {
    await login(rootEmail, rootPassword);
    const main = await post("/main-category", { main_category_name: suffix, description: "Recovery", sort_order: 97204 });
    const category = await post("/category", { main_category_id: main.main_category_id, category_name: suffix, description: "Recovery", sort_order: 97204 });
    const scope = await (await page.request.get(`${api}/catalog-scopes/default`)).json();
    await post(`/catalog-scope/${scope.scope_id}/main-category`, { main_category_name: suffix, description: "Recovery", sort_order: 97204 });
    const scopedCategory = await post(`/catalog-scope/${scope.scope_id}/category`, { main_category_id: main.main_category_id, category_name: suffix, description: "Recovery", sort_order: 97204 });
    const type = await post("/test-type", { test_name: suffix, validity_duration: 12, description: "Recovery" });
    const signingCategory = await post("/competency-category", { category_code: suffix, category_name: suffix, description: "Recovery", active: true });
    const personInput = { full_name: suffix, organization: "Porto Marine", person_type: "Internal", competency_category_id: signingCategory.competency_category_id, active: true };
    const person = await post("/competent-person", personInput);
    const image = await page.request.post(`${api}/competent-person/${person.competent_person_id}/signing-profile/signature`, { multipart: { file: { name: "signature.png", mimeType: "image/png", buffer: signaturePNG } } }); expect(image.status()).toBe(200);
    const ownerEmail = `owner-${suffix}@example.com`, otherEmail = `other-${suffix}@example.com`, password = "Recovery-test-123!";
    const owner = await post("/user", { first_name: "Own", last_name: "Recovery", email: ownerEmail, password, role: "ADMIN", status: "ACTIVE" }); cleanup.push(`/user/${owner.user_id}`);
    const other = await post("/user", { first_name: "Other", last_name: "Recovery", email: otherEmail, password, role: "ADMIN", status: "ACTIVE" }); cleanup.push(`/user/${other.user_id}`);
    expect((await page.request.put(`${api}/user/${owner.user_id}/signing-profile`, { data: { competency_category_id: signingCategory.competency_category_id } })).status()).toBe(200);
    const asset = await post("/asset", { name: suffix, description: "Recovery", photo: "", datasheet: "", status: "ACTIVE", asset_kind: "COMPONENTIZED", location: "Warehouse", assigned_project: "" });
    const component = await post("/component", { asset_id: asset.asset_id, category_id: category.category_id, scope_category_id: scopedCategory.scope_category_id, name: suffix, serial_number: suffix, manufacturer: "PMS", model: "Recovery", location: "Warehouse", assigned_project: "", equipment_type: "Equipment", structure: "Fixed", class: "A", class_code: "A1", safety_critical: "YES", description: "Recovery" });
    const certificateInput = { component_id: component.component_id, certificate_name: suffix, test_id: type.test_id, issue_date: "2026-01-02T00:00:00Z", expiry_date: "2027-01-02T00:00:00Z", certificate_file: "", issuing_authority: "PMS", imca_ref: "D018", imca_d018: "Recovery", maintenance_notes: "", competency_category_ids: [signingCategory.competency_category_id] };
    const cert = await post("/certificate", certificateInput);
    const certificateAPI = `${api}/certificate/${cert.certificate_id}`;
    const certificateURL = `/assets/${asset.asset_id}/components/${component.component_id}/certificates/${cert.certificate_id}`;
    const region = page.getByRole("region", { name: "Certificate issuance history", exact: true });
    const rowFor = (number: string) => region.getByRole("row").filter({ has: page.getByRole("cell", { name: number, exact: true }) });
    const approveFailure = async (mode: string, own = false, throughUI = false) => {
      let preview, issuance;
      if (throughUI) {
        await page.goto(certificateURL);
        await page.getByLabel("Generated certificate competent person", { exact: true }).and(page.getByRole("button")).click();
        await page.getByRole("option", { name: new RegExp(`^${person.full_name}`) }).click();
        const form = page.getByRole("region", { name: "Generated certificate preview", exact: true });
        await form.getByLabel("Generated certificate issue date", { exact: true }).fill("2026-10-04");
        await form.getByLabel("Test remarks (optional)", { exact: true }).fill("Saved recovery details");
        const previewEvent = page.waitForResponse(r => r.url() === `${certificateAPI}/generated-preview` && r.request().method() === "POST");
        await form.getByRole("button", { name: "Preview examination certificate", exact: true }).click();
        const previewHTTP = await previewEvent; expect(previewHTTP.status()).toBe(200); preview = await previewHTTP.json();
        await page.getByRole("region", { name: "Examination certificate PDF review", exact: true }).getByRole("button", { name: "Approve and issue certificate", exact: true }).click();
        await page.route(`${certificateAPI}/generated-issuance`, route => continueWithFault(route, mode), { times: 1 });
        const issueEvent = page.waitForResponse(r => r.url() === `${certificateAPI}/generated-issuance` && r.request().method() === "POST");
        await page.getByRole("dialog", { name: "Issue examination certificate", exact: true }).getByRole("button", { name: "Confirm issuance", exact: true }).click();
        const issueHTTP = await issueEvent; expect(issueHTTP.status()).toBe(503); issuance = (await issueHTTP.json()).issuance;
        await expect(form.getByText(`Approval saved as ${issuance.document_number}. The current certificate is unchanged. Check issuance history for status.`, { exact: true })).toBeVisible();
      } else {
        const previewHTTP = await page.request.post(`${certificateAPI}/generated-preview`, { data: { ...(own ? {} : { signer_id: person.competent_person_id }), issue_date: "2026-10-04", remarks: "Saved recovery details" } });
        expect(previewHTTP.status(), await previewHTTP.text()).toBe(200); preview = await previewHTTP.json();
        const issueHTTP = await page.request.post(`${certificateAPI}/generated-issuance`, { data: { preview_token: preview.preview_token }, headers: faultHeaders(mode) });
        expect(issueHTTP.status(), await issueHTTP.text()).toBe(503); issuance = (await issueHTTP.json()).issuance;
        await page.goto(certificateURL);
      }
      expect(issuance.state).toBe("FAILED"); expect(issuance.snapshot).toEqual(preview.snapshot);
      await expect(rowFor(issuance.document_number).getByText("Failed", { exact: true })).toBeVisible();
      return { issuance, preview };
    };
    const before = await (await page.request.get(certificateAPI)).json();
    const stored = await approveFailure("after-write");
    expect(await (await page.request.get(certificateAPI)).json()).toEqual(before);
    await logout(); await login(otherEmail, password); await page.goto(certificateURL);
    await expect(rowFor(stored.issuance.document_number)).toBeVisible();
    await expect(region.getByRole("button", { name: "Retry issuance", exact: true })).toHaveCount(0);
    expect((await page.request.post(`${certificateAPI}/issuances/${stored.issuance.issuance_id}/retry`)).status()).toBe(403);
    await logout(); await login(rootEmail, rootPassword); await page.goto(certificateURL);
    expect((await page.request.put(`${api}/competent-person/${person.competent_person_id}`, { data: { ...personInput, organization: "Changed after approval" } })).status()).toBe(200);
    // Continue the real HTTP request with a render fault. Success proves stored bytes were reused.
    const retryPath = `${certificateAPI}/issuances/${stored.issuance.issuance_id}/retry`;
    await page.route(retryPath, route => continueWithFault(route, "render"), { times: 1 });
    const retryPromise = page.waitForResponse(r => r.url() === retryPath && r.request().method() === "POST");
    await rowFor(stored.issuance.document_number).getByRole("button", { name: "Retry issuance", exact: true }).click();
    const retriedHTTP = await retryPromise; expect(retriedHTTP.status(), await retriedHTTP.text()).toBe(200); const completed = await retriedHTTP.json();
    expect(completed.issuance_id).toBe(stored.issuance.issuance_id); expect(completed.document_sha256).toBe(stored.issuance.document_sha256); expect(completed.snapshot).toEqual(stored.preview.snapshot);
    await expect(rowFor(completed.document_number).getByText("Completed", { exact: true })).toBeVisible();
    await expect(rowFor(completed.document_number).getByRole("button", { name: "Abandon approval", exact: true })).toHaveCount(0);
    const linkHTTP = await page.request.get(`${certificateAPI}/issuances/${completed.issuance_id}/file`); expect(linkHTTP.status()).toBe(200); const savedURL = (await linkHTTP.json()).url;
    const savedPDF = await request.get(savedURL); expect(savedPDF.status()).toBe(200); const originalBytes = await savedPDF.body();
    expect(createHash("sha256").update(originalBytes).digest("hex")).toBe(completed.document_sha256);
    const rendering = await approveFailure("render", false, true);
    const renderRetry = page.waitForResponse(r => r.url().endsWith(`/issuances/${rendering.issuance.issuance_id}/retry`));
    await rowFor(rendering.issuance.document_number).getByRole("button", { name: "Retry issuance", exact: true }).click(); expect((await renderRetry).status()).toBe(200);
    await expect(rowFor(rendering.issuance.document_number).getByText("Completed", { exact: true })).toBeVisible();
    await expect(page.getByText(`Approval saved as ${rendering.issuance.document_number}. The current certificate is unchanged. Check issuance history for status.`, { exact: true })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Examination certificate PDF review", exact: true })).toHaveCount(0);
    const abandoned = await approveFailure("after-write", false, true);
    const beforeAbandon = await (await page.request.get(certificateAPI)).json();
    const archiveReason = "Retired after reviewing the approval history";
    const archiveModal = page.getByRole("dialog", { name: "Archive certificate" });
    const openArchive = async () => {
      await page.getByRole("button", { name: "Archive certificate", exact: true }).click();
      await archiveModal.getByRole("textbox", { name: "Archive reason" }).fill(archiveReason);
      await archiveModal.getByRole("button", { name: "Archive", exact: true }).click();
    };
    await openArchive();
    await expect(archiveModal.getByText(/Finish or abandon the renewal/)).toBeVisible();
    await expect(archiveModal.getByText(`Approval ${abandoned.issuance.issuance_id}. Use Issuance history to resolve it.`)).toBeVisible();
    await archiveModal.getByRole("button", { name: "Cancel", exact: true }).click();
    await rowFor(abandoned.issuance.document_number).getByRole("button", { name: "Abandon approval", exact: true }).click();
    const modal = page.getByRole("dialog", { name: "Abandon this approval?", exact: true }); await expect(modal).toBeVisible();
    await modal.getByRole("button", { name: "Cancel", exact: true }).click(); await expect(rowFor(abandoned.issuance.document_number).getByText("Failed", { exact: true })).toBeVisible();
    await rowFor(abandoned.issuance.document_number).getByRole("button", { name: "Abandon approval", exact: true }).click();
    const abandonPath = `${certificateAPI}/issuances/${abandoned.issuance.issuance_id}/abandon`;
    await page.route(abandonPath, route => continueWithFault(route, "delete"), { times: 1 });
    const abandonPromise = page.waitForResponse(r => r.url() === abandonPath);
    await modal.getByRole("button", { name: "Abandon approval", exact: true }).click(); expect((await abandonPromise).status()).toBe(503);
    await expect(rowFor(abandoned.issuance.document_number).getByText("Abandoned; file deletion failed.", { exact: true })).toBeVisible();
    await openArchive();
    await expect(archiveModal.getByText(/complete any required file cleanup before archiving/)).toBeVisible();
    await archiveModal.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByText(`Approval ${abandoned.issuance.document_number} was abandoned. Its reserved number remains in history. Prepare a new preview to issue a certificate.`, { exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Examination certificate PDF review", exact: true })).toHaveCount(0);
    await expect(rowFor(abandoned.issuance.document_number).getByRole("button", { name: "Retry issuance", exact: true })).toHaveCount(0);
    expect((await page.request.post(`${certificateAPI}/issuances/${abandoned.issuance.issuance_id}/retry`)).status()).toBe(409);
    await rowFor(abandoned.issuance.document_number).getByRole("button", { name: "Retry file deletion", exact: true }).click();
    await expect(rowFor(abandoned.issuance.document_number).getByText("Abandoned; unissued file deleted.", { exact: true })).toBeVisible();
    expect(await (await page.request.get(certificateAPI)).json()).toEqual(beforeAbandon);
    expect((await page.request.post(`${certificateAPI}/issuances/${abandoned.issuance.issuance_id}/cleanup`)).status()).toBe(200);
    await logout(); await login(ownerEmail, password);
    expect((await page.request.post(`${api}/account/signing-profile/signature`, { multipart: { file: { name: "own.png", mimeType: "image/png", buffer: signaturePNG } } })).status()).toBe(200);
    const own = await approveFailure("after-write", true);
    await expect(rowFor(own.issuance.document_number).getByRole("button", { name: "Retry issuance", exact: true })).toBeVisible();
    await expect(rowFor(abandoned.issuance.document_number).getByRole("button", { name: "Retry file deletion", exact: true })).toHaveCount(0);
    await rowFor(own.issuance.document_number).getByRole("button", { name: "Retry issuance", exact: true }).click();
    await expect(rowFor(own.issuance.document_number).getByText("Completed", { exact: true })).toBeVisible();
    await logout(); await login(rootEmail, rootPassword);
    const external = { approval_id: randomUUID(), competent_person_id: person.competent_person_id, issue_date: "2026-10-05", expiry_date: "2027-10-05", file: { name: "original-recovery.pdf", mimeType: "application/pdf", buffer: pdf } };
    const externalHTTP = await page.request.post(`${certificateAPI}/external-renewal`, { multipart: external, headers: faultHeaders("before-write") }); expect(externalHTTP.status()).toBe(503);
    const externalFailed = (await externalHTTP.json()).issuance;
    await page.goto(certificateURL);
    const externalRow = rowFor("original-recovery.pdf");
    await externalRow.getByRole("button", { name: "Retry issuance", exact: true }).click();
    await expect(page.getByText("storage has no approved external file; choose the same original renewal file and retry", { exact: true })).toBeVisible();
    const originalInput = externalRow.getByLabel("Original renewal file for original-recovery.pdf", { exact: true });
    await originalInput.setInputFiles({ name: "wrong.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 wrong bytes") });
    const mismatch = page.waitForResponse(r => r.url().endsWith(`/issuances/${externalFailed.issuance_id}/retry`));
    await externalRow.getByRole("button", { name: "Retry issuance", exact: true }).click(); expect((await mismatch).status()).toBe(409);
    await originalInput.setInputFiles({ name: "original-recovery.pdf", mimeType: "application/pdf", buffer: pdf });
    await externalRow.getByRole("button", { name: "Retry issuance", exact: true }).click(); await expect(externalRow.getByText("Completed", { exact: true })).toBeVisible();
    const externalLink = await (await page.request.get(`${certificateAPI}/issuances/${externalFailed.issuance_id}/file`)).json(); expect(await (await request.get(externalLink.url)).body()).toEqual(pdf);
    const stale = await approveFailure("render");
    const laterExternal = await page.request.post(`${certificateAPI}/external-renewal`, { multipart: { ...external, approval_id: randomUUID(), file: { ...external.file, name: "later-recovery.pdf" } } }); expect(laterExternal.status()).toBe(200);
    expect((await page.request.post(`${certificateAPI}/issuances/${stale.issuance.issuance_id}/retry`)).status()).toBe(409);
    await page.reload(); await expect(rowFor(stale.issuance.document_number).getByRole("button", { name: "Retry issuance", exact: true })).toHaveCount(0);
    await rowFor(stale.issuance.document_number).getByRole("button", { name: "Abandon approval", exact: true }).click(); await modal.getByRole("button", { name: "Abandon approval", exact: true }).click();
    await expect(rowFor(stale.issuance.document_number).getByText("Abandoned; unissued file deleted.", { exact: true })).toBeVisible();
    for (const width of [320, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 }); const close = page.getByRole("button", { name: "Close primary navigation", exact: true }); if (width < 1101 && await close.isVisible()) await close.click();
      await expect(region.getByRole("table")).toBeVisible(); expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    }
    await openArchive();
    await expect(archiveModal).toBeHidden();
    await expect(page.getByText("Archived", { exact: true })).toBeVisible();
    await expect(rowFor(completed.document_number).getByText("Completed", { exact: true })).toBeVisible();
    const archivedFile = await page.request.get(`${certificateAPI}/issuances/${completed.issuance_id}/file`);
    expect(archivedFile.status()).toBe(200);
    expect(await (await request.get((await archivedFile.json()).url)).body()).toEqual(originalBytes);
    expect(await (await request.get(savedURL)).body()).toEqual(originalBytes);
    await test.info().attach("recovered-issued-examination.pdf", { body: originalBytes, contentType: "application/pdf" });
  } catch (error) { failed = true; throw error; }
  finally {
    // Restore the super-admin session for fixture cleanup even after an owner journey fails.
    const errors: string[] = [];
    let headers: { Authorization: string } | undefined;
    try { const loginHTTP = await request.post(`${api}/login`, { data: { email: rootEmail, password: rootPassword }, timeout: 5_000 }); if (!loginHTTP.ok()) throw new Error(`HTTP ${loginHTTP.status()}`); headers = { Authorization: `Bearer ${(await loginHTTP.json()).token}` }; } catch (error) { errors.push(`Cleanup login: ${String(error)}`); }
    if (headers) for (const path of cleanup.reverse()) { try { const response = await request.delete(`${api}${path}`, { headers, timeout: 5_000 }); if (![200, 404].includes(response.status())) errors.push(`${path}: HTTP ${response.status()}`); } catch (error) { errors.push(`${path}: ${String(error)}`); } }
    if (errors.length) { await test.info().attach("recovery-cleanup-errors", { body: errors.join("\n"), contentType: "text/plain" }); if (!failed) throw new Error(errors.join("\n")); }
  }
});

test("switching renewal sources clears the selected external file", async ({ page, request }) => {
  const token = await signInForMaintenance(page);
  const suffix = `Source switch ${Date.now()}`;
  const create = <T,>(path: string, data: object) =>
    requestMaintenance<T>(request, token, path, { method: "POST", status: 201, data });
  const scope = await create<{ scope_id: string }>("/catalog-scope", { scope_name: suffix });
  const catalog = `/catalog-scope/${scope.scope_id}`;
  const main = await create<{ main_category_id: string }>(catalog + "/main-category", {
    main_category_name: suffix, sort_order: 1,
  });
  const category = await create<{ category_id: string; scope_category_id: string }>(catalog + "/category", {
    main_category_id: main.main_category_id, category_name: suffix, sort_order: 1,
  });
  const type = await create<{ test_id: string }>("/test-type", { test_name: suffix, validity_duration: 12 });
  const signingCategory = await create<{ competency_category_id: string }>("/competency-category", {
    category_code: `SWITCH-${Date.now()}`, category_name: suffix, active: true,
  });
  await create("/competent-person", {
    full_name: suffix, person_type: "Internal", organization: "PMS",
    competency_category_id: signingCategory.competency_category_id, active: true,
  });
  const asset = await create<{ asset_id: string }>("/asset", { name: suffix, status: "ACTIVE" });
  const component = await create<{ component_id: string }>("/component", {
    ...category, asset_id: asset.asset_id, name: suffix, safety_critical: "NO",
  });
  const cert = await create<{ certificate_id: string }>("/certificate", {
    component_id: component.component_id, certificate_name: suffix, test_id: type.test_id,
    issuing_authority: "PMS",
    issue_date: "2026-01-02T00:00:00Z", expiry_date: "2027-01-02T00:00:00Z",
    competency_category_ids: [signingCategory.competency_category_id],
  });

  await page.goto(`/assets/${asset.asset_id}/components/${component.component_id}/certificates/${cert.certificate_id}`);
  const external = page.getByRole("button", { name: "Upload external document", exact: true });
  const generated = page.getByRole("button", { name: "Generate examination certificate", exact: true });
  const file = page.getByLabel("Certificate renewal file");
  const renew = page.getByRole("button", { name: "Renew/change certificate", exact: true });
  await external.click();
  await file.setInputFiles({ name: "discarded.png", mimeType: "image/png", buffer: signaturePNG });
  await page.getByText("Select competent person", { exact: true }).click();
  await page.getByRole("option", { name: new RegExp(suffix) }).click();
  await expect(page.getByText("discarded.png", { exact: true })).toBeVisible();
  await expect(renew).toBeEnabled();

  await generated.click();
  await expect(file).toHaveCount(0);
  await external.click();
  await expect(file).toHaveValue("");
  await expect(page.getByText("discarded.png", { exact: true })).toHaveCount(0);
  await expect(renew).toBeDisabled();

  await file.setInputFiles({ name: "replacement.pdf", mimeType: "application/pdf", buffer: pdf });
  await expect(renew).toBeEnabled();
  await renew.click();
  await expect(page.getByText("Certificate renewed", { exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "replacement.pdf", exact: true })).toBeVisible();
  const certPath = `/certificate/${cert.certificate_id}`;
  const history = await requestMaintenance<{ data: { history_id: string; source: string }[] }>(
    request, token, certPath + "/history?page=1&limit=20");
  expect(history.data.map(({ source }) => source)).toEqual(["EXTERNAL"]);
  const download = await requestMaintenance<{ url: string }>(
    request, token, `${certPath}/history/${history.data[0].history_id}/file`);
  const saved = await request.get(download.url);
  await expect(saved).toBeOK();
  expect(await saved.body()).toEqual(pdf);
});

test("external renewal publishes dates and original bytes in one request and preserves legacy history", async ({ page, request }) => {
  const email = process.env.PLAYWRIGHT_ADMIN_EMAIL;
  const password = process.env.PLAYWRIGHT_ADMIN_PASSWORD;
  const prefix = process.env.AMS_TEST_STORAGE_PREFIX;
  expect(email, "runner admin email").toBeTruthy();
  expect(password, "runner admin password").toBeTruthy();
  expect(prefix, "runner storage scope").toBeTruthy();
  const login = await request.post(`${api}/login`, { data: { email, password } });
  expect(login.status()).toBe(200);
  const token: string = (await login.json()).token;
  const headers = { Authorization: `Bearer ${token}` };
  const suffix = `renewal-${Date.now()}`;
  const cleanup: string[] = [];
  const post = async (path: string, data: unknown, idField: string) => {
    const response = await request.post(`${api}${path}`, { headers, data });
    expect(response.status(), await response.text()).toBe(201);
    const body = await response.json();
    expect(body[idField]).toBeTruthy();
    return body;
  };
  try {
    const main = await post("/main-category", { main_category_name: suffix, description: "Renewal baseline", sort_order: 97205 }, "main_category_id");

    const category = await post("/category", { main_category_id: main.main_category_id, category_name: suffix, description: "Renewal baseline", sort_order: 97205 }, "category_id");

    const scopeResponse = await request.get(`${api}/catalog-scopes/default`, { headers });
    expect(scopeResponse.status()).toBe(200);
    const scope = await scopeResponse.json();
    await post(`/catalog-scope/${scope.scope_id}/main-category`, { main_category_name: suffix, description: "Renewal baseline", sort_order: 97205 }, "scope_main_category_id");

    const scopedCategory = await post(`/catalog-scope/${scope.scope_id}/category`, { main_category_id: main.main_category_id, category_name: suffix, description: "Renewal baseline", sort_order: 97205 }, "scope_category_id");

    const type = await post("/test-type", { test_name: suffix, validity_duration: 12, description: "Renewal baseline" }, "test_id");

    const signerCategory = await post("/competency-category", { category_code: suffix, category_name: suffix, description: "Renewal baseline", active: true }, "competency_category_id");
    // These profiles have no delete API; the disposable database owns cleanup.
    const signer = await post("/competent-person", { full_name: suffix, person_type: "Internal", organization: "Porto Marine", competency_category_id: signerCategory.competency_category_id, active: true }, "competent_person_id");
    const asset = await post("/asset", { name: suffix, description: "Renewal baseline", photo: "", datasheet: "", status: "ACTIVE", asset_kind: "COMPONENTIZED", location: "Warehouse", assigned_project: "" }, "asset_id");

    const component = await post("/component", { asset_id: asset.asset_id, category_id: category.category_id, scope_category_id: scopedCategory.scope_category_id, name: suffix, serial_number: suffix, manufacturer: "PMS", model: "Baseline", location: "Warehouse", assigned_project: "", equipment_type: "Equipment", structure: "Fixed", class: "A", class_code: "A1", safety_critical: "YES", description: "Renewal baseline" }, "component_id");

    const certificate = await post("/certificate", { component_id: component.component_id, certificate_name: suffix, test_id: type.test_id, issue_date: "2026-01-02T00:00:00Z", expiry_date: "2027-01-02T00:00:00Z", certificate_file: "", issuing_authority: "PMS", imca_ref: "D018", imca_d018: "Baseline", maintenance_notes: "", competency_category_ids: [signerCategory.competency_category_id] }, "certificate_id");
    const certificatePath = `/certificate/${certificate.certificate_id}`;
    const noExpiryType = await post("/test-type", { test_name: `External no expiry ${suffix}`, validity_duration: null, requires_renewal: false, description: "External non-expiring renewal" }, "test_id");

    const noExpiry = await post("/certificate", { component_id:component.component_id, certificate_name:`No expiry ${suffix}`, test_id:noExpiryType.test_id, issue_date:"2026-01-02T00:00:00Z", expiry_date:null, certificate_file:"", issuing_authority:"PMS", imca_ref:"D018", imca_d018:"No expiry", maintenance_notes:"", competency_category_ids:[signerCategory.competency_category_id] }, "certificate_id");

    const adminEmail = `${suffix}@example.com`;
    const adminPassword = "external-renewal-password";
    const admin = await post("/user", { first_name: "External", last_name: "Administrator", email: adminEmail, password: adminPassword, role: "ADMIN", status: "ACTIVE" }, "user_id");
    cleanup.push(`/user/${admin.user_id}`);

    await page.goto("/login");
    await page.getByLabel("Email").fill(email!);
    await page.getByLabel("Password").fill(password!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    // UI login replaces the account's persisted access token. Use the browser's
    // cookie-authenticated context for all following API assertions and cleanup.
    const browserRequest: APIRequestContext = page.request;
    const legacy = await browserRequest.post(`${api}${certificatePath}/file`, { multipart: { competent_person_id: signer.competent_person_id, expected_renewal_version: certificate.renewal_version, file: { name: "legacy-examination.pdf", mimeType: "application/pdf", buffer: pdf } } });
    expect(legacy.status(), await legacy.text()).toBe(200);
    const renewals: string[] = [];
    const patches: string[] = [];
    page.on("request", outgoing => { if (outgoing.method() === "POST" && outgoing.url().endsWith(`${certificatePath}/external-renewal`)) renewals.push(outgoing.url()); if (outgoing.method() === "PATCH" && outgoing.url().endsWith(certificatePath)) patches.push(outgoing.url()); });
    const detailPath = `/assets/${asset.asset_id}/components/${component.component_id}/certificates/${certificate.certificate_id}`;
    const staleEditor = await page.context().newPage();
    await staleEditor.goto(detailPath + "/edit");
    await staleEditor.getByRole("textbox", { name: "Maintenance notes" }).fill("Stale edit from another tab");
    await page.goto(detailPath);
    await expect(page.getByRole("region", { name: "Generated certificate signing" })).toBeVisible();
    await page.getByRole("button", { name: "Upload external document", exact: true }).click();
    await expect(page.getByLabel("Certificate renewal file")).toBeVisible();
    await page.getByLabel("Certificate renewal file").setInputFiles({ name: "too-large.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(10 * 1024 * 1024 + 1, 65) });
    await expect(page.getByText("Certificate file must be 10 MB or smaller.")).toBeVisible();
    expect(renewals).toHaveLength(0);
    await page.getByLabel("Certificate renewal issue date").fill("2026-10-02");
    await expect(page.getByLabel("Certificate renewal expiry date")).toHaveValue("2027-10-02");
    await page.getByLabel("Certificate renewal file").setInputFiles({ name: "baseline-renewal.pdf", mimeType: "application/pdf", buffer: pdf });
    await page.getByText("Select competent person", { exact: true }).click();
    await page.getByRole("option", { name: new RegExp(signer.full_name) }).click();
    await page.getByLabel("Certificate renewal expiry date").fill("");
    await expect(page.getByLabel("Certificate renewal expiry date")).toHaveValue("");
    await expect(page.getByRole("button", { name:"Renew/change certificate", exact:true })).toBeDisabled();
    await page.getByLabel("Certificate renewal issue date").fill("");
    await expect(page.getByLabel("Certificate renewal issue date")).toHaveValue("");
    await page.getByLabel("Certificate renewal issue date").fill("2026-10-02");
    await expect(page.getByLabel("Certificate renewal expiry date")).toHaveValue("2027-10-02");
    expect(renewals).toHaveLength(0);
    await page.getByRole("button", { name: "Renew/change certificate", exact: true }).click();
    await expect(page.getByText("Certificate renewed", { exact: true })).toBeVisible();
    expect(renewals).toHaveLength(1);
    expect(patches).toHaveLength(0);
    await staleEditor.locator("form").getByRole("button", { name: "Save certificate" }).click();
    await expect(staleEditor.getByText("The certificate changed. Reopen it and try again.")).toBeVisible();
    await staleEditor.close();
    await expect(page.getByRole("cell", { name: "baseline-renewal.pdf", exact: true })).toBeVisible();
    const currentResponse = await browserRequest.get(`${api}${certificatePath}`);
    expect(currentResponse.status()).toBe(200);
    const current = await currentResponse.json();
    expect(current.issue_date).toBe("2026-10-02T00:00:00Z");
    expect(current.expiry_date).toBe("2027-10-02T00:00:00Z");
    expect(current.certificate_file.startsWith(prefix)).toBe(true);
    expect(current.maintenance_notes).not.toBe("Stale edit from another tab");
    const historyResponse = await browserRequest.get(`${api}${certificatePath}/history?page=1&limit=20`);
    expect(historyResponse.status()).toBe(200);
    const history = await historyResponse.json();
    expect(history.data).toHaveLength(2);
    const external = history.data.find((row: {source:string}) => row.source === "EXTERNAL");
    const old = history.data.find((row: {source:string}) => row.source === "LEGACY");
    expect(external.signer_name).toBe(signer.full_name);
    expect(external.document_number).toBe("");
    expect(old.snapshot_available).toBe(false);
    expect(old.issue_date).toBeNull();
    expect(old.signer_name).toBe("");
    const linkResponse = await browserRequest.get(`${api}${certificatePath}/history/${external.history_id}/file`);
    expect(linkResponse.status()).toBe(200);
    const storedDocument = await request.get((await linkResponse.json()).url);
    expect(storedDocument.status()).toBe(200);
    expect(await storedDocument.body()).toEqual(pdf);
    const historyRegion = page.getByRole("region", { name: "Certificate issuance history" });
    await expect(historyRegion.getByText("External renewal", { exact: true })).toBeVisible();
    await expect(historyRegion.getByText("Legacy upload", { exact: true })).toBeVisible();
    await expect(historyRegion.getByText("Historical snapshot unavailable", { exact: true })).toBeVisible();
    for (const [name, historyID] of [["baseline-renewal.pdf", external.history_id], ["legacy-examination.pdf", old.history_id]]) {
      const historyLink = await browserRequest.get(`${api}${certificatePath}/history/${historyID}/file`);
      expect(historyLink.status()).toBe(200);
      const expectedDocument = new URL((await historyLink.json()).url);
      const openedDocumentRequest = page.context().waitForEvent("request", outgoing => {
        const url = new URL(outgoing.url());
        return url.origin === expectedDocument.origin && url.pathname === expectedDocument.pathname;
      });
      const popupEvent = page.waitForEvent("popup");
      await historyRegion.getByRole("row").filter({ has: page.getByRole("cell", { name, exact: true }) }).getByRole("button", { name: "View uploaded document" }).click();
      const popup = await popupEvent;
      try {
        // Headless PDF viewers may leave the tab at about:blank. Check the actual
        // document request; fresh signed URLs may differ only in their query.
        const openedDocumentURL = (await openedDocumentRequest).url();
        const openedDocument = await request.get(openedDocumentURL);
        expect(openedDocument.status()).toBe(200);
        expect(await openedDocument.body()).toEqual(pdf);
      } finally {
        await popup.close();
      }
    }
    for (const width of [320,768,1024,1440]) {
      await page.setViewportSize({ width,height:900 });
      // Cloudscape opens the mobile navigation drawer on the first narrow
      // viewport and hides the main page until the user closes it.
      const closeNavigation = page.getByRole("button", { name: "Close primary navigation", exact: true });
      if (width < 1101 && await closeNavigation.isVisible()) {
        await closeNavigation.click();
        await expect(page.getByRole("button", { name: "Open primary navigation", exact: true })).toBeVisible();
      }
      await expect(page.getByLabel("Certificate renewal file")).toBeVisible();
      await expect(historyRegion.getByRole("table")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
    }
    await page.reload();
    await expect(page.getByRole("cell", { name: "baseline-renewal.pdf", exact: true })).toBeVisible();
    await page.setViewportSize({ width:1440,height:900 });
    await page.goto("/account");
    await page.getByRole("button", { name: "Sign out", exact:true }).click();
    await page.getByLabel("Email").fill(adminEmail);
    await page.getByLabel("Password").fill(adminPassword);
    await page.getByRole("button", { name: "Sign in", exact:true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto(`/assets/${asset.asset_id}/components/${component.component_id}/certificates/${noExpiry.certificate_id}`);
    await page.getByRole("button", { name: "Upload external document", exact:true }).click();
    await expect(page.getByLabel("Certificate renewal expiry date")).toHaveCount(0);
    await page.getByLabel("Certificate renewal issue date").fill("2026-10-04");
    await page.getByLabel("Certificate renewal file").setInputFiles({ name:"external-no-expiry.png", mimeType:"image/png", buffer:signaturePNG });
    await page.getByText("Select competent person", { exact:true }).click();
    await page.getByRole("option", { name:new RegExp(signer.full_name) }).click();
    await page.getByRole("button", { name:"Upload/change certificate", exact:true }).click();
    await expect(page.getByText("Certificate renewed", { exact:true })).toBeVisible();
    const noExpiryCurrent = await page.request.get(`${api}/certificate/${noExpiry.certificate_id}`);
    expect((await noExpiryCurrent.json()).expiry_date).toBeNull();
    const noExpiryHistory = await page.request.get(`${api}/certificate/${noExpiry.certificate_id}/history`);
    expect((await noExpiryHistory.json()).data[0].signer_name).toBe(signer.full_name);
  } finally {
    // Leave retained certificate and equipment records for the isolated runner to remove with the database.
    const rootLogin = await request.post(`${api}/login`, { data:{ email,password } });
    expect(rootLogin.status()).toBe(200);
    const cleanupHeaders = { Authorization:`Bearer ${(await rootLogin.json()).token}` };
    for (const path of cleanup.reverse()) {
      const response = await request.delete(`${api}${path}`, { headers:cleanupHeaders });
      expect([200, 404], `cleanup ${path}`).toContain(response.status());
    }
  }
});

test("SUPER_ADMIN manages signers and approves stored certificates; ADMIN issues only as themselves", async ({ page, request }) => {
  const rootEmail = process.env.PLAYWRIGHT_ADMIN_EMAIL;
  const rootPassword = process.env.PLAYWRIGHT_ADMIN_PASSWORD;
  expect(rootEmail).toBeTruthy();
  expect(rootPassword).toBeTruthy();
  expect(process.env.AMS_TEST_STORAGE_PREFIX).toBeTruthy();
  test.setTimeout(180_000);
  const suffix = `managed-signers-${Date.now()}`;
  const adminEmail = `${suffix}@example.com`;
  const adminPassword = "Managed-signing-test-123!";
  const cleanup: string[] = [];
  let cleanupHeaders: { Authorization: string } | undefined;
  let testBodyFailed = false;
  const loginUI = async (email: string, password: string) => {
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  };
  const post = async (path: string, data: unknown, idField: string) => {
    const response = await page.request.post(`${api}${path}`, { data });
    expect(response.status(), await response.text()).toBe(201);
    const body = await response.json();
    expect(body[idField]).toBeTruthy();
    return body;
  };
  const select = async (label: string, option: string) => {
    // Cloudscape labels the trigger, dialog, and listbox; only the button opens it.
    await page.getByLabel(label, { exact: true }).and(page.getByRole("button")).click();
    await page.getByRole("option", { name: new RegExp(`^${option}`) }).click();
  };
  const narrow = async (width: number) => {
    await page.setViewportSize({ width, height: 900 });
    const close = page.getByRole("button", { name: "Close primary navigation", exact: true });
    if (width < 1101 && await close.isVisible()) await close.click();
  };
  try {
    await loginUI(rootEmail!, rootPassword!);
    const main = await post("/main-category", { main_category_name: suffix, description: "Signer selection", sort_order: 97206 }, "main_category_id");

    const category = await post("/category", { main_category_id: main.main_category_id, category_name: suffix, description: "Signer selection", sort_order: 97206 }, "category_id");

    const scopeResponse = await page.request.get(`${api}/catalog-scopes/default`);
    expect(scopeResponse.status()).toBe(200);
    const scope = await scopeResponse.json();
    await post(`/catalog-scope/${scope.scope_id}/main-category`, { main_category_name: suffix, description: "Signer selection", sort_order: 97206 }, "scope_main_category_id");

    const scopedCategory = await post(`/catalog-scope/${scope.scope_id}/category`, { main_category_id: main.main_category_id, category_name: suffix, description: "Signer selection", sort_order: 97206 }, "scope_category_id");

    const type = await post("/test-type", { test_name: suffix, validity_duration: 12, description: "Signer selection" }, "test_id");

    const noExpiryType = await post("/test-type", { test_name: `No expiry ${suffix}`, validity_duration: null, requires_renewal: false, description: "Non-expiring examination" }, "test_id");

    const allowedCategory = await post("/competency-category", { category_code: suffix, category_name: suffix, description: "Allowed signer", active: true }, "competency_category_id");
    const otherCategory = await post("/competency-category", { category_code: `other-${suffix}`, category_name: `Other ${suffix}`, description: "Other signer", active: true }, "competency_category_id");
    const personInput = { full_name: `Eligible ${suffix}`, person_type: "Internal", organization: "SYNERGY INNOVATIVE DIVING EQUIPMENT TRADING LLC", competency_category_id: allowedCategory.competency_category_id, active: true };
    const eligible = await post("/competent-person", personInput, "competent_person_id");
    const unsigned = await post("/competent-person", { ...personInput, full_name: `Unsigned ${suffix}` }, "competent_person_id");
    const inactive = await post("/competent-person", { ...personInput, full_name: `Inactive ${suffix}`, active: false }, "competent_person_id");
    const wrongCategory = await post("/competent-person", { ...personInput, full_name: `Wrong ${suffix}`, competency_category_id: otherCategory.competency_category_id }, "competent_person_id");
    const blank = await post("/competent-person", { ...personInput, full_name: `Incomplete ${suffix}`, organization: "\t " }, "competent_person_id");
    const admin = await post("/user", { first_name: "Managed", last_name: "Examiner", email: adminEmail, password: adminPassword, role: "ADMIN", status: "ACTIVE" }, "user_id");
    cleanup.push(`/user/${admin.user_id}`);
    const asset = await post("/asset", { name: suffix, description: "Signer selection", photo: "", datasheet: "", status: "ACTIVE", asset_kind: "COMPONENTIZED", location: "Warehouse", assigned_project: "" }, "asset_id");

    const component = await post("/component", { asset_id: asset.asset_id, category_id: category.category_id, scope_category_id: scopedCategory.scope_category_id, name: suffix, serial_number: suffix, manufacturer: "PMS", model: "Signer", location: "Warehouse", assigned_project: "", equipment_type: "Equipment", structure: "Fixed", class: "A", class_code: "A1", safety_critical: "YES", description: "Signer selection" }, "component_id");

    const certificateInput = { component_id: component.component_id, certificate_name: suffix, test_id: type.test_id, issue_date: "2026-01-02T00:00:00Z", expiry_date: "2027-01-02T00:00:00Z", certificate_file: "", issuing_authority: "PMS", imca_ref: "D018", imca_d018: "Signer selection", maintenance_notes: "", competency_category_ids: [allowedCategory.competency_category_id] };
    const certificate = await post("/certificate", certificateInput, "certificate_id");

    expect(certificate.competency_category_ids).toEqual([allowedCategory.competency_category_id]);
    const unrestricted = await post("/certificate", { ...certificateInput, certificate_name: `Unrestricted ${suffix}`, competency_category_ids: [] }, "certificate_id");

    expect(unrestricted.competency_category_ids).toEqual([]);
    const noExpiryCertificate = await post("/certificate", { ...certificateInput, certificate_name: `No expiry ${suffix}`, test_id: noExpiryType.test_id, expiry_date: null }, "certificate_id");

    const certificateURL = `/assets/${asset.asset_id}/components/${component.component_id}/certificates/${certificate.certificate_id}`;
    const certificateAPI = `${api}/certificate/${certificate.certificate_id}`;
    const unrestrictedURL = `/assets/${asset.asset_id}/components/${component.component_id}/certificates/${unrestricted.certificate_id}`;
    const unrestrictedAPI = `${api}/certificate/${unrestricted.certificate_id}`;
    const personAPI = `${api}/competent-person/${eligible.competent_person_id}/signing-profile`;
    const adminAPI = `${api}/user/${admin.user_id}/signing-profile`;
    // Unrestricted certificates include eligible people retained by earlier tests.
    // Capture that shared baseline before this test saves any signing images.
    const baselineChoices = await page.request.get(`${unrestrictedAPI}/generated-signers`);
    expect(baselineChoices.status(), await baselineChoices.text()).toBe(200);
    const baselineSignerIds: string[] = (await baselineChoices.json()).map((row: { signer_id: string }) => row.signer_id);
    for (const person of [eligible, unsigned, inactive, wrongCategory, blank]) {
      expect(baselineSignerIds, "this test's unsigned fixtures must not be eligible yet").not.toContain(person.competent_person_id);
    }
    // Populate excluded people too: inactivity/category, rather than a missing
    // image, must be the reason they are absent from the generated dropdown.
    for (const person of [inactive, wrongCategory, blank]) {
      const response = await page.request.post(`${api}/competent-person/${person.competent_person_id}/signing-profile/signature`, { multipart: { file: { name: "signature.png", mimeType: "image/png", buffer: signaturePNG } } });
      expect(response.status(), await response.text()).toBe(200);
    }

    await page.goto("/administration");
    const management = page.getByRole("region", { name: "Certificate signer management", exact: true });
    await expect(management).toBeVisible();
    await select("Competent person signature", eligible.full_name);
    await expect(management.getByText("No competent person signature saved.", { exact: true })).toBeVisible();
    const file = management.locator('input[type="file"]');
    await file.setInputFiles({ name: "signature.png", mimeType: "image/png", buffer: signaturePNG });
    await management.getByRole("button", { name: "Save competent person signature", exact: true }).click();
    const preview = management.getByRole("img", { name: "Saved signature or stamp", exact: true });
    await expect(preview).toHaveJSProperty("naturalWidth", 120);
    const firstProfile = await page.request.get(personAPI);
    expect(firstProfile.status()).toBe(200);
    const firstID = (await firstProfile.json()).signature.signature_id;
    const firstImage = await page.request.get(`${personAPI}/signatures/${firstID}/file`);
    expect(firstImage.status()).toBe(200);
    const firstBytes = await firstImage.body();
    expect(firstBytes[24], "saved PNG bit depth").toBe(8);
    await file.setInputFiles({ name: "replacement.jpg", mimeType: "image/jpeg", buffer: signatureJPEG });
    await management.getByRole("button", { name: "Save competent person signature", exact: true }).click();
    await expect(preview).toHaveJSProperty("naturalWidth", 160);
    await expect(preview).toHaveJSProperty("naturalHeight", 64);
    const replacementSignature = (await (await page.request.get(personAPI)).json()).signature;
    const replacementImage = await page.request.get(`${personAPI}/signatures/${replacementSignature.signature_id}/file`);
    expect(replacementImage.status()).toBe(200);
    const replacementBytes = await replacementImage.body();
    expect(replacementBytes[24], "JPEG-normalized competent-person PNG bit depth").toBe(8);
    expect(createHash("sha256").update(replacementBytes).digest("hex")).toBe(replacementSignature.sha256);
    const retained = await page.request.get(`${personAPI}/signatures/${firstID}/file`);
    expect(retained.status()).toBe(200);
    expect(await retained.body()).toEqual(firstBytes);
    await file.setInputFiles({ name: "invalid.png", mimeType: "image/png", buffer: pdf });
    await management.getByRole("button", { name: "Save competent person signature", exact: true }).click();
    await expect(management.getByText("choose a valid PNG or JPEG signature image", { exact: true })).toBeVisible();
    await file.setInputFiles([]);

    await select("Admin signing account", adminEmail);
    await select("Admin signing competency category", allowedCategory.category_name);
    await management.getByRole("button", { name: "Save admin signing category", exact: true }).click();
    await expect(page.getByText("Admin signing category saved", { exact: true })).toBeVisible();
    const assigned = await page.request.get(adminAPI);
    expect(assigned.status()).toBe(200);
    expect((await assigned.json()).competency_category_id).toBe(allowedCategory.competency_category_id);
    for (const width of [320, 768, 1024, 1440]) {
      await narrow(width);
      await expect(management.getByLabel("Admin signing competency category", { exact: true }).and(management.getByRole("button"))).toBeVisible();
      await expect(preview).toBeVisible();
      expect((await preview.boundingBox())!.width).toBeLessThanOrEqual(width);
    }
    await page.reload();
    await select("Admin signing account", adminEmail);
    await expect(management.getByLabel("Admin signing competency category", { exact: true }).and(management.getByRole("button"))).toContainText(allowedCategory.category_name);

    await page.goto(certificateURL);
    const signing = page.getByRole("region", { name: "Generated certificate signing", exact: true });
    await expect(signing).toBeVisible();
    await signing.getByLabel("Generated certificate competent person", { exact: true }).and(signing.getByRole("button")).click();
    await expect(page.getByRole("option", { name: new RegExp(eligible.full_name) })).toBeVisible();
    for (const person of [unsigned, inactive, wrongCategory, blank]) await expect(page.getByRole("option", { name: new RegExp(person.full_name) })).toHaveCount(0);
    await page.getByRole("option", { name: new RegExp(eligible.full_name) }).click();
    await expect(signing.getByRole("img", { name: "Saved signature or stamp", exact: true })).toHaveJSProperty("naturalWidth", 160);
    const eligibleResponse = await page.request.get(`${certificateAPI}/generated-signers`);
    expect(eligibleResponse.status()).toBe(200);
    expect((await eligibleResponse.json()).map((row: { signer_id: string }) => row.signer_id)).toEqual([eligible.competent_person_id]);
    const unrestrictedChoices = await page.request.get(`${unrestrictedAPI}/generated-signers`);
    expect(unrestrictedChoices.status()).toBe(200);
    expect((await unrestrictedChoices.json()).map((row: { signer_id: string }) => row.signer_id).sort()).toEqual([...baselineSignerIds, eligible.competent_person_id, wrongCategory.competent_person_id].sort());
    expect((await page.request.post(`${unrestrictedAPI}/generated-signer`, { data: { signer_id: wrongCategory.competent_person_id } })).status()).toBe(200);
    expect((await page.request.post(`${certificateAPI}/generated-signer`, { data: { signer_id: wrongCategory.competent_person_id } })).status()).toBe(400);

    const previewForm = signing.getByRole("region", { name: "Generated certificate preview", exact: true });
    const pdfReview = signing.getByRole("region", { name: "Examination certificate PDF review", exact: true });
    const expectExaminationFormSpacing = async () => {
      const details = previewForm.getByRole("group", { name: "Examination details", exact: true });
      await expect(details).toBeVisible();
      // Keep the accessible group name without a leaking hidden legend over the date.
      await expect(previewForm.getByText("Examination details", { exact: true })).toBeHidden();
      const label = details.getByText("Generated certificate issue date", { exact: true });
      const issue = details.getByLabel("Generated certificate issue date", { exact: true });
      const expiry = details.getByLabel("Generated certificate expiry date", { exact: true });
      await expect(label).toBeVisible();
      await expect(issue).toBeVisible();
      await expect(expiry).toBeVisible();
      const labelBox = (await label.boundingBox())!, issueBox = (await issue.boundingBox())!, expiryBox = (await expiry.boundingBox())!;
      expect(issueBox.y - (labelBox.y + labelBox.height), "issue date label must clear its input").toBeGreaterThanOrEqual(3);
      const remarksLabel = (await details.getByText("Test remarks (optional)", { exact: true }).boundingBox())!;
      expect(remarksLabel.y - Math.max(issueBox.y + issueBox.height, expiryBox.y + expiryBox.height), "space below date fields").toBeGreaterThanOrEqual(12);
      const remarksBox = (await details.getByLabel("Test remarks (optional)", { exact: true }).boundingBox())!;
      const measurementsLabel = (await details.getByText("Measurements (optional)", { exact: true }).boundingBox())!;
      expect(measurementsLabel.y - (remarksBox.y + remarksBox.height), "space between optional fields").toBeGreaterThanOrEqual(12);
    };
    await previewForm.getByLabel("Generated certificate issue date", { exact: true }).fill("2026-10-04");
    await expect(previewForm.getByLabel("Generated certificate expiry date", { exact: true })).toHaveValue("2027-10-04");
    await previewForm.getByLabel("Test remarks (optional)", { exact: true }).fill("Examiné — Ω Ж\nSecond line");
    await previewForm.getByLabel("Measurements (optional)", { exact: true }).fill("Applied pressure: 10 bar");
    const beforePreview = await (await page.request.get(certificateAPI)).json();
    const uploadsBeforePreview = await (await page.request.get(`${certificateAPI}/uploads`)).json();
    const makePreview = async () => {
      const [response] = await Promise.all([
        page.waitForResponse((response) => response.url() === `${certificateAPI}/generated-preview` && response.request().method() === "POST", { timeout: 35_000 }),
        previewForm.getByRole("button", { name: /^(Preview examination certificate|Refresh PDF preview)$/ }).click(),
      ]);
      expect(response.status(), await response.text()).toBe(200);
      const data = await response.json();
      await expect(pdfReview).toBeVisible();
      expect(data.document_number).toMatch(/^PMS-CE-261004-.+-XX$/);
      expect(data.snapshot.signer.signer_id).toBe(eligible.competent_person_id);
      expect(data.snapshot.signer.organization).toBe(personInput.organization);
      expect(data.snapshot.expiry_date).toBe("2027-10-04");
      expect(data.snapshot.template_version).toBe("pms-examination-a4-v3");
      expect(Buffer.from(data.pdf_base64, "base64").subarray(0, 5).toString()).toBe("%PDF-");
      return data;
    };
    const reviewed = await makePreview();
    expect(reviewed.snapshot.remarks).toBe("Examiné — Ω Ж\nSecond line");
    expect(reviewed.snapshot.measurements).toBe("Applied pressure: 10 bar");
    await test.info().attach("examination-preview.pdf", { body: Buffer.from(reviewed.pdf_base64, "base64"), contentType: "application/pdf" });
    const iframe = pdfReview.locator('iframe[title="Examination certificate PDF preview"]');
    await expect(iframe).toHaveAttribute("src", /^blob:/);
    const oldBlob = (await iframe.getAttribute("src"))!;
    expect(await page.evaluate(async (url) => (await (await fetch(url)).arrayBuffer()).byteLength, oldBlob)).toBeGreaterThan(1000);
    expect((await page.request.post(`${certificateAPI}/generated-preview/validate`, { data: { preview_token: reviewed.preview_token } })).status()).toBe(204);
    expect((await page.request.post(`${unrestrictedAPI}/generated-preview/validate`, { data: { preview_token: reviewed.preview_token } })).status()).toBe(400);
    for (const width of [320, 768, 1024, 1440]) {
      await narrow(width);
      await expectExaminationFormSpacing();
      await expect(iframe).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    }
    await previewForm.getByRole("button", { name: "Cancel PDF preview", exact: true }).click();
    await expect(pdfReview).toHaveCount(0);
    await expect.poll(() => page.evaluate(async (url) => { try { await fetch(url); return true; } catch { return false; } }, oldBlob)).toBe(false);
    await expect(previewForm.getByLabel("Measurements (optional)", { exact: true })).toHaveValue("Applied pressure: 10 bar");
    await makePreview();
    const longRemarks = Array(60).fill("A recorded pressure observation with readable continuation.").join("\n");
    await previewForm.getByLabel("Test remarks (optional)", { exact: true }).fill(longRemarks);
    await expect(pdfReview).toHaveCount(0);
    const cleanLongPreview = await makePreview();
    const trailingBlankRemarks = `${longRemarks}\n \t\n\n`;
    await previewForm.getByLabel("Test remarks (optional)", { exact: true }).fill(trailingBlankRemarks);
    await previewForm.getByLabel("Measurements (optional)", { exact: true }).fill("Applied pressure: 10 bar\n\n");
    await expect(pdfReview).toHaveCount(0);
    const longPreview = await makePreview();
    expect(longPreview.snapshot.remarks).toBe(trailingBlankRemarks);
    expect(longPreview.snapshot.measurements).toBe("Applied pressure: 10 bar\n\n");
    expect(longPreview.pdf_base64 === cleanLongPreview.pdf_base64, "trailing blank paragraphs must not add headings or shift content").toBe(true);
    expect((await page.request.post(`${certificateAPI}/generated-preview/validate`, { data: { preview_token: longPreview.preview_token } })).status()).toBe(204);
    expect((Buffer.from(longPreview.pdf_base64, "base64").toString("latin1").match(/\/Type\s*\/Page(?:\s|\/)/g) ?? []).length).toBeGreaterThan(1);
    await test.info().attach("examination-preview-long.pdf", { body: Buffer.from(longPreview.pdf_base64, "base64"), contentType: "application/pdf" });
    await page.reload();
    await expect(pdfReview).toHaveCount(0);
    await select("Generated certificate competent person", eligible.full_name);
    await expect(previewForm.getByLabel("Test remarks (optional)", { exact: true })).toHaveValue("");
    const afterPreview = await (await page.request.get(certificateAPI)).json();
    for (const key of ["issue_date", "expiry_date", "certificate_file", "updated_at"]) expect(afterPreview[key]).toEqual(beforePreview[key]);
    expect(await (await page.request.get(`${certificateAPI}/uploads`)).json()).toEqual(uploadsBeforePreview);

    await page.goto(`/assets/${asset.asset_id}/components/${component.component_id}/certificates/${noExpiryCertificate.certificate_id}`);
    await select("Generated certificate competent person", eligible.full_name);
    await expect(previewForm.getByLabel("Generated certificate expiry date", { exact: true })).toHaveCount(0);
    await expect(previewForm.getByText("This test has no expiry date.", { exact: true })).toBeVisible();
    const noExpiryResponse = page.waitForResponse((response) => response.url() === `${api}/certificate/${noExpiryCertificate.certificate_id}/generated-preview` && response.request().method() === "POST");
    await previewForm.getByRole("button", { name: "Preview examination certificate", exact: true }).click();
    const noExpiryHTTP = await noExpiryResponse;
    expect(noExpiryHTTP.status()).toBe(200);
    const noExpiryPDF = await noExpiryHTTP.json();
    expect(noExpiryPDF.snapshot.expiry_date).toBe("");
    expect(noExpiryPDF.snapshot.validity_period).toBe("No expiry");
    await expect(pdfReview).toBeVisible();
    await page.goto(certificateURL);

    // Changing the person after selection must invalidate the server resolver.
    const deactivate = await page.request.put(`${api}/competent-person/${eligible.competent_person_id}`, { data: { ...personInput, active: false } });
    expect(deactivate.status()).toBe(200);
    const rejected = await page.request.post(`${certificateAPI}/generated-signer`, { data: { signer_id: eligible.competent_person_id } });
    expect(rejected.status()).toBe(400);
    expect((await page.request.post(`${certificateAPI}/generated-preview/validate`, { data: { preview_token: reviewed.preview_token } })).status()).toBe(409);
    await page.reload();
    await expect(signing.getByText(/No eligible competent person has a saved signature/)).toBeVisible();
    expect((await page.request.put(`${api}/competent-person/${eligible.competent_person_id}`, { data: personInput })).status()).toBe(200);

    // The certificate sidebar exposes Sign out as a menuitem in a closed menu.
    // Account has a visible Sign out button, as used by the own-profile test.
    await page.goto("/account");
    await expect(page.getByRole("heading", { name: "Account", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Sign out", exact: true }).click({ timeout: 10_000 });
    await expect(page).toHaveURL(/\/login$/);
    // Sign-out clears the root's persisted token. Obtain a fresh API token for
    // category changes and cleanup, independently of the ordinary admin UI.
    const rootLogin = await request.post(`${api}/login`, { data: { email: rootEmail, password: rootPassword } });
    expect(rootLogin.status()).toBe(200);
    cleanupHeaders = { Authorization: `Bearer ${(await rootLogin.json()).token}` };
    await loginUI(adminEmail, adminPassword);
    await page.goto(certificateURL);
    await expect(signing.getByText(/Your signing profile is not eligible/)).toBeVisible();
    await page.goto("/account");
    await page.locator('input[type="file"]').setInputFiles({ name: "own.png", mimeType: "image/png", buffer: signaturePNG });
    await page.getByRole("button", { name: "Save signature", exact: true }).click();
    await expect(page.getByRole("img", { name: "Saved signature or stamp", exact: true })).toHaveJSProperty("naturalWidth", 120);
    await page.goto(certificateURL);
    await expect(signing.getByText("Managed Examiner", { exact: true })).toBeVisible();
    await expect(signing.getByLabel("Generated certificate competent person", { exact: true }).and(signing.getByRole("button"))).toHaveCount(0);
    await expect(signing.getByRole("img", { name: "Saved signature or stamp", exact: true })).toHaveJSProperty("naturalWidth", 120);
    const ownChoices = await page.request.get(`${certificateAPI}/generated-signers`);
    expect(ownChoices.status()).toBe(200);
    expect((await ownChoices.json()).map((row: { signer_id: string }) => row.signer_id)).toEqual([admin.user_id]);
    expect((await page.request.get(personAPI)).status()).toBe(403);
    expect((await page.request.put(adminAPI, { data: { competency_category_id: otherCategory.competency_category_id } })).status()).toBe(403);
    expect((await page.request.post(`${certificateAPI}/generated-signer`, { data: { signer_id: eligible.competent_person_id } })).status()).toBe(403);
    // Category rules are creation-time configuration. Compare two real records
    // instead of trying to alter them through an unsupported PATCH field.
    const categoryB = await request.put(adminAPI, { headers: cleanupHeaders, data: { competency_category_id: otherCategory.competency_category_id } });
    expect(categoryB.status()).toBe(200);
    await page.reload();
    await expect(signing.getByText(/Your signing profile is not eligible/)).toBeVisible();
    expect((await page.request.post(`${certificateAPI}/generated-signer`, { data: {} })).status()).toBe(400);
    await page.goto(unrestrictedURL);
    await expect(signing.getByText("Managed Examiner", { exact: true })).toBeVisible();
    await expect(signing.getByLabel("Generated certificate competent person", { exact: true }).and(signing.getByRole("button"))).toHaveCount(0);
    await expect(signing.getByRole("img", { name: "Saved signature or stamp", exact: true })).toHaveJSProperty("naturalWidth", 120);
    expect((await page.request.post(`${unrestrictedAPI}/generated-signer`, { data: {} })).status()).toBe(200);
    const categoryA = await request.put(adminAPI, { headers: cleanupHeaders, data: { competency_category_id: allowedCategory.competency_category_id } });
    expect(categoryA.status()).toBe(200);
    await page.goto(certificateURL);
    // Ordinary admins get the same preview workflow with only their account identity.
    await expect(previewForm).toBeVisible();
    await previewForm.getByLabel("Generated certificate issue date", { exact: true }).fill("2026-10-04");
    const ownPreviewResponse = page.waitForResponse((response) => response.url() === `${certificateAPI}/generated-preview` && response.request().method() === "POST");
    await previewForm.getByRole("button", { name: "Preview examination certificate", exact: true }).click();
    const ownPreviewHTTP = await ownPreviewResponse;
    expect(ownPreviewHTTP.status()).toBe(200);
    const ownPreview = await ownPreviewHTTP.json();
    expect(ownPreview.snapshot.template_version).toBe("pms-examination-a4-v3");
    expect(ownPreview.snapshot.signer.owner_kind).toBe("ACCOUNT");
    expect(ownPreview.snapshot.signer.signer_id).toBe(admin.user_id);
    await expect(pdfReview).toBeVisible();
    await previewForm.getByLabel("Generated certificate expiry date", { exact: true }).fill("2026-10-03");
    await expect(pdfReview).toHaveCount(0);
    await expect(previewForm.getByRole("button", { name: "Preview examination certificate", exact: true })).toBeDisabled();
    await previewForm.getByLabel("Generated certificate expiry date", { exact: true }).fill("2027-10-04");
    await previewForm.getByLabel("Test remarks (optional)", { exact: true }).fill("x".repeat(4001));
    await expect(previewForm.getByRole("button", { name: "Preview examination certificate", exact: true })).toBeDisabled();
    await previewForm.getByLabel("Test remarks (optional)", { exact: true }).fill("Own examination");
    await previewForm.getByLabel("Test remarks (optional)", { exact: true }).fill("Unsupported emoji 🚀");
    const glyphFailureResponse = page.waitForResponse((response) => response.url() === `${certificateAPI}/generated-preview` && response.request().method() === "POST");
    await previewForm.getByRole("button", { name: "Preview examination certificate", exact: true }).click();
    expect((await glyphFailureResponse).status()).toBe(400);
    await expect(previewForm.getByText(/characters unsupported by the PDF font/)).toBeVisible();
    await expect(pdfReview).toHaveCount(0);
    await previewForm.getByLabel("Test remarks (optional)", { exact: true }).fill("Own examination");
    // Install the browser clock before preview so its expiry timer is controlled.
    await page.clock.install();
    const expiresResponse = page.waitForResponse((response) => response.url() === `${certificateAPI}/generated-preview` && response.request().method() === "POST");
    await previewForm.getByRole("button", { name: "Preview examination certificate", exact: true }).click();
    expect((await expiresResponse).status()).toBe(200);
    await expect(pdfReview).toBeVisible();
    await page.clock.fastForward(31 * 60 * 1000);
    await expect(pdfReview).toHaveCount(0);
    await expect(previewForm.getByText(/This preview expired/)).toBeVisible();
    await expect(previewForm.getByLabel("Test remarks (optional)", { exact: true })).toHaveValue("Own examination");
    for (const width of [320, 768, 1024, 1440]) {
      await narrow(width);
      await expect(signing.getByText("Managed Examiner", { exact: true })).toBeVisible();
      await expect(signing.getByRole("img", { name: "Saved signature or stamp", exact: true })).toBeVisible();
    }
    const cleared = await request.put(adminAPI, { headers: cleanupHeaders, data: { competency_category_id: null } });
    expect(cleared.status()).toBe(200);
    await page.reload();
    await expect(signing.getByText(/Your signing profile is not eligible/)).toBeVisible();
    await expect(signing.getByRole("img", { name: "Saved signature or stamp", exact: true })).toHaveCount(0);
    expect((await page.request.post(`${certificateAPI}/generated-signer`, { data: {} })).status()).toBe(400);
    // Restore real browser time after the deliberate preview-expiry check.
    await page.clock.setSystemTime(new Date());
    // Restore eligibility after the preceding category/expiry checks, then approve through the real UI.
    const restoreForIssue = await request.put(adminAPI, { headers: cleanupHeaders, data: { competency_category_id: allowedCategory.competency_category_id } });
    expect(restoreForIssue.status()).toBe(200);
    await page.goto(certificateURL);
    await expect(previewForm).toBeVisible();
    await previewForm.getByLabel("Generated certificate issue date", { exact: true }).fill("2026-10-04");
    await previewForm.getByLabel("Test remarks (optional)", { exact: true }).fill("Approved own examination — Ω");
    const ownApprovalPreview = page.waitForResponse(response => response.url() === `${certificateAPI}/generated-preview` && response.request().method() === "POST");
    await previewForm.getByRole("button", { name: "Preview examination certificate", exact: true }).click();
    const approvedReviewHTTP = await ownApprovalPreview;
    expect(approvedReviewHTTP.status()).toBe(200);
    const approvedReview = await approvedReviewHTTP.json();
    await pdfReview.getByRole("button", { name: "Approve and issue certificate", exact: true }).click();
    const confirm = page.getByRole("dialog", { name: "Issue examination certificate", exact: true });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Back to review", exact: true }).click();
    expect((await (await page.request.get(`${certificateAPI}/issuances`)).json()).data).toHaveLength(0);
    for (const width of [320, 768, 1024, 1440]) {
      await narrow(width);
      await expect(pdfReview.getByRole("button", { name: "Approve and issue certificate", exact: true })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    }
    await pdfReview.getByRole("button", { name: "Approve and issue certificate", exact: true }).click();
    const issueHTTP = page.waitForResponse(response => response.url() === `${certificateAPI}/generated-issuance` && response.request().method() === "POST");
    await confirm.getByRole("button", { name: "Confirm issuance", exact: true }).click();
    const issueResponse = await issueHTTP;
    expect(issueResponse.status(), await issueResponse.text()).toBe(200);
    const firstIssued = await issueResponse.json();
    expect(firstIssued.state).toBe("COMPLETED");
    expect(firstIssued.document_number).toBe(approvedReview.document_number.replace(/-XX$/, "-01"));
    expect(firstIssued.snapshot).toEqual(approvedReview.snapshot);
    const historyRegion = page.getByRole("region", { name: "Certificate issuance history", exact: true });
    await expect(historyRegion.getByRole("cell", { name: firstIssued.document_number, exact: true })).toBeVisible();
    await expect(page.getByText("Certificate issued", { exact: true })).toBeVisible();
    const duplicateIssued = await page.request.post(`${certificateAPI}/generated-issuance`, { data: { preview_token: approvedReview.preview_token } });
    expect(duplicateIssued.status()).toBe(200);
    expect(await duplicateIssued.json()).toEqual(firstIssued);
    const currentIssued = await (await page.request.get(certificateAPI)).json();
    expect(currentIssued.issue_date).toBe("2026-10-04T00:00:00Z");
    expect(currentIssued.expiry_date).toBe("2027-10-04T00:00:00Z");
    expect(currentIssued.certificate_file.startsWith(process.env.AMS_TEST_STORAGE_PREFIX)).toBe(true);
    const ownPDFLink = await page.request.get(`${certificateAPI}/issuances/${firstIssued.issuance_id}/file`);
    expect(ownPDFLink.status()).toBe(200);
    const ownDocumentURL = (await ownPDFLink.json()).url;
    const ownDocument = await request.get(ownDocumentURL);
    expect(ownDocument.status()).toBe(200);
    const ownDocumentBytes = await ownDocument.body();
    expect(ownDocumentBytes.subarray(0, 5).toString()).toBe("%PDF-");
    expect(createHash("sha256").update(ownDocumentBytes).digest("hex")).toBe(firstIssued.document_sha256);
    await test.info().attach("approved-own-examination-preview.pdf", { body: Buffer.from(approvedReview.pdf_base64, "base64"), contentType: "application/pdf" });
    await test.info().attach("issued-own-examination.pdf", { body: ownDocumentBytes, contentType: "application/pdf" });
    const issuedObjectPath = new URL(ownDocumentURL).pathname;
    const openedDocumentRequest = page.context().waitForEvent("request", browserRequest => {
      try { return new URL(browserRequest.url()).pathname === issuedObjectPath; } catch { return false; }
    });
    const popup = page.waitForEvent("popup");
    await historyRegion.getByRole("button", { name: "View issued PDF", exact: true }).click();
    const documentTab = await popup;
    // Fresh signed URLs can differ in their query string, and headless PDF viewers vary.
    expect(new URL((await openedDocumentRequest).url()).pathname).toBe(issuedObjectPath);
    await documentTab.close();
    await page.reload();
    await expect(historyRegion.getByRole("cell", { name: firstIssued.document_number, exact: true })).toBeVisible();
    // The owner may replace their signature without altering the issued document.
    await page.goto("/account");
    await page.locator('input[type="file"]').setInputFiles({ name: "future-signature.jpg", mimeType: "image/jpeg", buffer: signatureJPEG });
    await page.getByRole("button", { name: "Save signature", exact: true }).click();
    await expect(page.getByRole("img", { name: "Saved signature or stamp", exact: true })).toHaveJSProperty("naturalWidth", 160);
    expect(await (await request.get(ownDocumentURL)).body()).toEqual(ownDocumentBytes);
    await page.getByRole("button", { name: "Sign out", exact: true }).click({ timeout: 10_000 });
    await expect(page).toHaveURL(/\/login$/);
    await loginUI(rootEmail!, rootPassword!);
    cleanupHeaders = undefined; // Browser cookie authentication now owns cleanup.
    await page.goto(certificateURL);
    await select("Generated certificate competent person", eligible.full_name);
    await expect(previewForm).toBeVisible();
    await previewForm.getByLabel("Generated certificate issue date", { exact: true }).fill("2026-10-04");
    await previewForm.getByLabel("Test remarks (optional)", { exact: true }).fill("Approved competent-person examination");
    const rootPreviewPromise = page.waitForResponse(response => response.url() === `${certificateAPI}/generated-preview` && response.request().method() === "POST");
    await previewForm.getByRole("button", { name: "Preview examination certificate", exact: true }).click();
    const rootPreviewHTTP = await rootPreviewPromise;
    expect(rootPreviewHTTP.status()).toBe(200);
    const rootReviewed = await rootPreviewHTTP.json();
    await pdfReview.getByRole("button", { name: "Approve and issue certificate", exact: true }).click();
    const rootIssuePromise = page.waitForResponse(response => response.url() === `${certificateAPI}/generated-issuance` && response.request().method() === "POST");
    await confirm.getByRole("button", { name: "Confirm issuance", exact: true }).click();
    const rootIssueHTTP = await rootIssuePromise;
    expect(rootIssueHTTP.status(), await rootIssueHTTP.text()).toBe(200);
    const rootIssued = await rootIssueHTTP.json();
    expect(rootIssued.document_number).toBe(firstIssued.document_number.replace(/-01$/, "-02"));
    expect(rootIssued.snapshot.signer.owner_kind).toBe("COMPETENT_PERSON");
    expect(rootIssued.snapshot.signer.signer_id).toBe(eligible.competent_person_id);
    await expect(historyRegion.getByRole("cell", { name: rootIssued.document_number, exact: true })).toBeVisible();
    await expect(historyRegion.getByRole("button", { name: "View issued PDF", exact: true })).toHaveCount(2);
    expect(await (await request.get(ownDocumentURL)).body()).toEqual(ownDocumentBytes);
    const rootDocumentLink = await page.request.get(`${certificateAPI}/issuances/${rootIssued.issuance_id}/file`);
    expect(rootDocumentLink.status()).toBe(200);
    const rootDocument = await request.get((await rootDocumentLink.json()).url);
    expect(rootDocument.status()).toBe(200);
    const rootBytes = await rootDocument.body();
    expect(createHash("sha256").update(rootBytes).digest("hex")).toBe(rootIssued.document_sha256);
    await test.info().attach("approved-competent-examination-preview.pdf", { body: Buffer.from(rootReviewed.pdf_base64, "base64"), contentType: "application/pdf" });
    await test.info().attach("issued-competent-examination.pdf", { body: rootBytes, contentType: "application/pdf" });
    // Direct browser requests cannot override the number or approve a stale reviewed source.
    expect((await page.request.post(`${certificateAPI}/generated-issuance`, { data: { preview_token: rootReviewed.preview_token, document_number: "FORGED" } })).status()).toBe(400);
    const staleReviewResponse = await page.request.post(`${certificateAPI}/generated-preview`, { data: { signer_id: eligible.competent_person_id, issue_date: "2026-10-04" } });
    expect(staleReviewResponse.status()).toBe(200);
    const staleToken = (await staleReviewResponse.json()).preview_token;
    expect((await page.request.put(`${api}/competent-person/${eligible.competent_person_id}`, { data: { ...personInput, organization: "Updated after review" } })).status()).toBe(200);
    expect((await page.request.post(`${certificateAPI}/generated-issuance`, { data: { preview_token: staleToken } })).status()).toBe(409);
    expect((await (await page.request.get(`${certificateAPI}/issuances`)).json()).data).toHaveLength(2);


  } catch (error) {
    testBodyFailed = true;
    throw error;
  } finally {
    const cleanupErrors: string[] = [];
    for (const path of cleanup.reverse()) {
      try {
        const response = cleanupHeaders
          ? await request.delete(`${api}${path}`, { headers: cleanupHeaders, timeout: 5_000 })
          : await page.request.delete(`${api}${path}`, { timeout: 5_000 });
        if (![200, 404].includes(response.status())) throw new Error(`HTTP ${response.status()}`);
      } catch (error) {
        cleanupErrors.push(`${path}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (cleanupErrors.length) {
      const description = cleanupErrors.join("\n");
      // Preserve the failed action/timeout; the isolated runner also cleans DB/R2.
      if (testBodyFailed) test.info().annotations.push({ type: "fixture cleanup failure", description });
      else throw new Error(`Managed signer fixture cleanup failed:\n${description}`);
    }
  }
});

test("ADMIN saves and replaces their own private signing image through Account while other roles cannot use it", async ({ page, request }) => {
  const rootEmail = process.env.PLAYWRIGHT_ADMIN_EMAIL;
  const rootPassword = process.env.PLAYWRIGHT_ADMIN_PASSWORD;
  expect(rootEmail, "runner super admin email").toBeTruthy();
  expect(rootPassword, "runner super admin password").toBeTruthy();
  expect(process.env.AMS_TEST_STORAGE_PREFIX, "runner storage scope").toBeTruthy();
  const rootLogin = await request.post(`${api}/login`, { data: { email: rootEmail, password: rootPassword } });
  expect(rootLogin.status()).toBe(200);
  const headers = { Authorization: `Bearer ${(await rootLogin.json()).token}` };
  const suffix = `signing-${Date.now()}`;
  const password = "Signing-profile-test-123!";
  const accounts: Array<{ user_id: string; email: string }> = [];
  const accountPath = "/account/signing-profile";
  const loginUI = async (email: string, accountPassword: string) => {
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(accountPassword);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/account");
    await expect(page.getByRole("heading", { name: "Account", exact: true })).toBeVisible();
  };
  const ownProfile = async () => {
    const response = await page.request.get(`${api}${accountPath}`);
    expect(response.status(), await response.text()).toBe(200);
    return response.json();
  };
  try {
    for (const [role, firstName] of [["ADMIN", "Own"], ["ADMIN", "Other"], ["USER", "Restricted"]]) {
      const email = `${firstName.toLowerCase()}-${suffix}@example.com`;
      const response = await request.post(`${api}/user`, { headers, data: { first_name: firstName, last_name: "Examiner", email, password, role, status: "ACTIVE" } });
      expect(response.status(), await response.text()).toBe(201);
      accounts.push({ user_id: (await response.json()).user_id, email });
    }
    await loginUI(accounts[0].email, password);
    await expect(page.getByRole("heading", { name: "Certificate signing profile", exact: true })).toBeVisible();
    await expect(page.getByText("No signature saved. Upload your signature or stamp below.", { exact: true })).toBeVisible();
    const initial = await ownProfile();
    expect(initial.full_name).toBe("Own Examiner");
    expect(initial.competency_category_id).toBeNull();
    expect(initial.signature).toBeNull();

    const organization = page.getByLabel("Signing organization", { exact: true });
    await expect(organization).toHaveValue("Porto Marine Services L.L.C.");
    await organization.fill(" ");
    await expect(page.getByText("Enter an organization between 1 and 200 characters.", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save signing details", exact: true })).toBeDisabled();
    await organization.fill("Porto Marine — Inspection");
    await page.getByRole("button", { name: "Save signing details", exact: true }).click();
    await expect(page.getByText("Signing details saved", { exact: true })).toBeVisible();
    await page.reload();
    await expect(organization).toHaveValue("Porto Marine — Inspection");

    const file = page.locator('input[type="file"]');
    await file.setInputFiles({ name: "signature.png", mimeType: "image/png", buffer: signaturePNG });
    await page.getByRole("button", { name: "Save signature", exact: true }).click();
    const preview = page.getByRole("img", { name: "Saved signature or stamp", exact: true });
    await expect(preview).toBeVisible();
    await expect(preview).toHaveJSProperty("naturalWidth", 120);
    await expect(preview).toHaveJSProperty("naturalHeight", 48);
    const first = (await ownProfile()).signature;
    const originalResponse = await page.request.get(`${api}${accountPath}/signatures/${first.signature_id}/file`);
    expect(originalResponse.status()).toBe(200);
    expect(originalResponse.headers()["cache-control"]).toBe("no-store");
    const originalBytes = await originalResponse.body();
    expect(originalBytes[24], "saved PNG bit depth").toBe(8);
    expect(createHash("sha256").update(originalBytes).digest("hex")).toBe(first.sha256);

    await file.setInputFiles({ name: "signature.jpg", mimeType: "image/jpeg", buffer: signatureJPEG });
    await page.getByRole("button", { name: "Save signature", exact: true }).click();
    await expect(preview).toHaveJSProperty("naturalWidth", 160);
    await expect(preview).toHaveJSProperty("naturalHeight", 64);
    const second = (await ownProfile()).signature;
    expect(second.signature_id).not.toBe(first.signature_id);
    const secondImage = await page.request.get(`${api}${accountPath}/signatures/${second.signature_id}/file`);
    expect(secondImage.status()).toBe(200);
    const secondBytes = await secondImage.body();
    expect(secondBytes[24], "JPEG-normalized account PNG bit depth").toBe(8);
    expect(createHash("sha256").update(secondBytes).digest("hex")).toBe(second.sha256);
    const retainedResponse = await page.request.get(`${api}${accountPath}/signatures/${first.signature_id}/file`);
    expect(retainedResponse.status()).toBe(200);
    expect(await retainedResponse.body()).toEqual(originalBytes);
    await page.reload();
    await expect(preview).toHaveJSProperty("naturalWidth", 160);
    expect((await ownProfile()).signature.signature_id).toBe(second.signature_id);

    await file.setInputFiles({ name: "fake-signature.png", mimeType: "image/png", buffer: pdf });
    await page.getByRole("button", { name: "Save signature", exact: true }).click();
    await expect(page.getByText("choose a valid PNG or JPEG signature image", { exact: true })).toBeVisible();
    expect((await ownProfile()).signature.signature_id).toBe(second.signature_id);
    await file.setInputFiles({ name: "too-large.png", mimeType: "image/png", buffer: Buffer.alloc(2 * 1024 * 1024 + 1) });
    await expect(page.getByText("Choose a signature image of 2 MB or smaller.", { exact: true }).and(page.locator(":not([aria-live])"))).toBeVisible();
    await expect(page.getByRole("button", { name: "Save signature", exact: true })).toBeDisabled();
    await file.setInputFiles([]);

    const spoof = await page.request.put(`${api}${accountPath}`, { data: { organization: "Changed", competency_category_id: "00000000-0000-0000-0000-000000000001" } });
    expect(spoof.status()).toBe(400);
    expect((await ownProfile()).competency_category_id).toBeNull();
    for (const width of [320, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      // Desktop navigation becomes a mobile drawer when the viewport narrows.
      // Cloudscape hides the main content while that drawer is open.
      const closeNavigation = page.getByRole("button", { name: "Close primary navigation", exact: true });
      if (width < 1101 && await closeNavigation.isVisible()) {
        await closeNavigation.click();
        await expect(page.getByRole("button", { name: "Open primary navigation", exact: true })).toBeVisible();
      }
      await expect(organization).toBeVisible();
      await expect(preview).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    }

    const otherLogin = await request.post(`${api}/login`, { data: { email: accounts[1].email, password } });
    expect(otherLogin.status()).toBe(200);
    const otherHeaders = { Authorization: `Bearer ${(await otherLogin.json()).token}` };
    const forbiddenRead = await request.get(`${api}${accountPath}/signatures/${first.signature_id}/file`, { headers: otherHeaders });
    expect(forbiddenRead.status()).toBe(404);
    const otherProfile = await request.get(`${api}${accountPath}?user_id=${accounts[0].user_id}`, { headers: otherHeaders });
    expect(otherProfile.status()).toBe(200);
    expect((await otherProfile.json()).user_id).toBe(accounts[1].user_id);
    expect((await otherProfile.json()).signature).toBeNull();

    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    await loginUI(accounts[2].email, password);
    await expect(page.getByRole("heading", { name: "Certificate signing profile", exact: true })).toHaveCount(0);
    const restrictedProfile = await page.request.get(`${api}${accountPath}`);
    expect(restrictedProfile.status()).toBe(403);
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    // Use the already-authenticated root API context to check its role gate.
    const superAdminProfile = await request.get(`${api}${accountPath}`, { headers });
    expect(superAdminProfile.status()).toBe(403);
  } finally {
    for (const account of accounts.reverse()) {
      const response = await request.delete(`${api}/user/${account.user_id}`, { headers });
      expect([200, 404], `cleanup signing account ${account.user_id}`).toContain(response.status());
    }
  }
});
