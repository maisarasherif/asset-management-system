import { expect, test } from "@playwright/test";
import { chooseOption, requestMaintenance, signInForMaintenance } from "../support/maintenance-playwright";

test("calendar dates stay the same across time zones while work order timestamps are local", async ({ browser, page, request }) => {
  const token = await signInForMaintenance(page);
  const name = `Calendar equipment ${Date.now()}`;
  const equipmentType = await requestMaintenance<{ equipment_type_id: string }>(request, token, "/equipment-type", {
    method: "POST", status: 201, data: { equipment_type_name: name, sort_order: 40 },
  });
  const testType = await requestMaintenance<{ test_id: string }>(request, token, "/test-type", {
    method: "POST", status: 201, data: { test_name: name, validity_duration: 12, requires_renewal: true },
  });
  const asset = await requestMaintenance<{ asset_id: string }>(request, token, "/asset", {
    method: "POST", status: 201, data: {
      name, status: "ACTIVE", asset_kind: "SINGLE_EQUIPMENT",
      single_equipment: { equipment_type_id: equipmentType.equipment_type_id, test_type_ids: [testType.test_id] },
    },
  });
  const assetPath = `/assets/${asset.asset_id}`;
  const componentList = await requestMaintenance<{ data: { component_id: string }[] }>(
    request, token, `/components/asset/${asset.asset_id}?component_kind=SELF&limit=1`,
  );
  const [self] = componentList.data;
  const certificate = await requestMaintenance<{ certificate_id: string }>(request, token, "/certificate", {
    method: "POST", status: 201, data: {
      component_id: self.component_id, test_id: testType.test_id, certificate_name: "Calendar test certificate",
      issuing_authority: "Isolated test lab", issue_date: "2024-02-29T00:00:00Z", expiry_date: "2024-06-15T00:00:00Z",
    },
  });
  const planTitle = "Calendar service test";
  await requestMaintenance(request, token, "/maintenance/plans", {
    method: "POST", status: 201, data: {
      asset_id: asset.asset_id, title: planTitle, interval_months: 6, next_due_date: "2032-02-29", active: true,
    },
  });
  const order = await requestMaintenance<{ work_order_id: string; created_at: string }>(request, token, "/maintenance/work-orders", {
    method: "POST", status: 201, data: { asset_id: asset.asset_id, title: "Calendar display order", description: "Check local event time" },
  });
  const showcaseParams = new URLSearchParams({ equipment_type_id: equipmentType.equipment_type_id, asset: asset.asset_id });
  const reference = new Date();
  const todayInDubai = new Date(reference.getTime() + 4 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const daysOverdue = (Date.parse(todayInDubai) - Date.parse("2024-06-15")) / 86400000;

  for (const timeZone of ["Asia/Dubai", "America/Los_Angeles"]) {
    await test.step(timeZone, async () => {
      const context = await browser.newContext({ locale: "en-US", timezoneId: timeZone, viewport: { width: 1600, height: 1000 } });
      try {
        const viewer = await context.newPage();
        await signInForMaintenance(viewer);
        await viewer.clock.setFixedTime(reference);
        await viewer.goto(`/equipment-showcase?${showcaseParams}`);
        const detail = viewer.getByRole("tabpanel", { name: "Equipment details" });
        await expect(detail.getByRole("row").filter({ hasText: "Calendar test certificate" })).toContainText("Jun 15, 2024");
        await expect(detail.getByRole("listitem").filter({ hasText: planTitle })).toContainText("Feb 29, 2032");

        await viewer.goto(`/maintenance/plans?asset_id=${asset.asset_id}`);
        await expect(viewer.getByRole("row").filter({ hasText: planTitle })).toContainText("Feb 29, 2032");

        await viewer.goto(assetPath);
        const workspaceCertificate = viewer.getByRole("row").filter({ hasText: "Calendar test certificate" });
        await expect(workspaceCertificate).toContainText("Jun 15, 2024");
        await expect(workspaceCertificate).toContainText(`${daysOverdue} d overdue`);

        await viewer.goto(`${assetPath}/components/${self.component_id}/certificates/${certificate.certificate_id}`);
        await expect(viewer.getByText("Feb 29, 2024", { exact: true })).toBeVisible();
        await expect(viewer.getByText("Jun 15, 2024", { exact: true })).toBeVisible();

        const localTime = new Intl.DateTimeFormat("en-US", {
          year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone,
        }).format(new Date(order.created_at));
        await viewer.goto(`/work-orders/${order.work_order_id}`);
        await expect(viewer.getByText(localTime, { exact: true })).toBeVisible();
      } finally {
        await context.close();
      }
    });
  }
});

test("manages equipment and certificates separately from Diving Systems", async ({ page, request }) => {
  const token = await signInForMaintenance(page);
  const suffix = Date.now();
  const individualType = "Diving Equipment";
  const emptyType = "Showcase workboats " + suffix;
  const equipmentName = "Individual dive compressor " + suffix;
  const spreadName = "Complete dive spread " + suffix;
  const otherAsset = "Unclassified pump " + suffix;
  const type = await requestMaintenance<{ equipment_type_id: string }>(request, token, "/equipment-type", {
    method: "POST", status: 201, data: { equipment_type_name: individualType, sort_order: 1 },
  });
  const empty = await requestMaintenance<{ equipment_type_id: string }>(request, token, "/equipment-type", {
    method: "POST", status: 201, data: { equipment_type_name: emptyType, sort_order: 2 },
  });
  const systems = await requestMaintenance<{ data: { equipment_type_id: string; equipment_type_name: string }[] }>(
    request, token, "/equipment-types?search=Diving%20Systems"
  );
  const systemsType = systems.data.find(({ equipment_type_name }) => equipment_type_name === "Diving Systems");
  expect(systemsType, "The migration provisions a Diving Systems catalog type").toBeDefined();
  const spread = await requestMaintenance<{ asset_id: string }>(request, token, "/asset", {
    method: "POST", status: 201, data: { name: spreadName, status: "ACTIVE", equipment_type_id: systemsType!.equipment_type_id },
  });
  const testType = await requestMaintenance<{ test_id: string }>(request, token, "/test-type", {
    method: "POST", status: 201, data: { test_name: "Showcase load test " + suffix, validity_duration: 12, requires_renewal: true },
  });
  const photo = "https://example.invalid/equipment-showcase.jpg";
  const cover = "https://example.invalid/diving-equipment-cover.jpg";
  await page.route(/^https:\/\/example\.invalid\/(equipment-showcase|diving-equipment-cover)\.jpg$/, (route) => route.fulfill({
    contentType: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"><rect width="160" height="100" fill="#5b748b"/></svg>',
  }));
  const asset = await requestMaintenance<{ asset_id: string; display_id: string }>(request, token, "/asset", {
    method: "POST", status: 201, data: {
      name: equipmentName, status: "ACTIVE", asset_kind: "SINGLE_EQUIPMENT", photo, location: "Workshop 2",
      single_equipment: { equipment_type_id: type.equipment_type_id, test_type_ids: [testType.test_id] },
    },
  });
  await requestMaintenance(request, token, "/asset", {
    method: "POST", status: 201, data: { name: otherAsset, status: "ACTIVE" },
  });
  const bridge = await requestMaintenance<{ self_component_id: string }>(request, token, "/asset/" + asset.asset_id + "/single-equipment");
  const certName = "Showcase generator certificate";
  const certificate = await requestMaintenance<{ certificate_id: string; renewal_version: number }>(request, token, "/certificate", {
    method: "POST", status: 201, data: {
      component_id: bridge.self_component_id, test_id: testType.test_id, certificate_name: certName,
      issuing_authority: "Isolated test lab", issue_date: new Date(suffix - 14 * 86400000).toISOString(),
      expiry_date: new Date(suffix - 2 * 86400000).toISOString(),
    },
  });
  await requestMaintenance(request, token, "/maintenance/plans", {
    method: "POST", status: 201, data: { asset_id: asset.asset_id, title: "Showcase generator service", interval_hours: 50, active: true },
  });
  await requestMaintenance(request, token, "/maintenance/quarantine", {
    method: "POST", status: 201, data: { asset_id: asset.asset_id, reason: "Workshop check" },
  });

  await page.goto("/catalog");
  const equipmentTypeRow = page.getByRole("row").filter({ hasText: individualType });
  await equipmentTypeRow.getByRole("button", { name: "Edit", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Edit equipment type" });
  await expect(editor.getByRole("textbox", { name: "Cover image URL" })).toHaveValue("");
  await editor.getByRole("textbox", { name: "Cover image URL" }).fill(cover);
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor).toBeHidden();
  await equipmentTypeRow.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(editor.getByRole("textbox", { name: "Cover image URL" })).toHaveValue(cover);
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();

  await page.getByRole("link", { name: "Equipment Showcase", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Equipment Showcase", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: individualType + " (1)", exact: true })).toBeVisible();
  await expect(page.getByText(/all equipment/i)).toHaveCount(0);
  await expect(page.getByRole("button", { name: new RegExp(equipmentName) })).toBeVisible();
  await expect(page.getByRole("button", { name: "Diving Systems", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: new RegExp(spreadName) })).toHaveCount(0);
  await expect(page.getByRole("button", { name: new RegExp(otherAsset) })).toHaveCount(0);
  const typeCard = page.getByRole("button", { name: individualType, exact: true });
  await expect(typeCard.locator("img")).toHaveAttribute("src", cover);
  await expect(typeCard).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: individualType + " overview" })).toBeVisible();
  const card = page.getByRole("button", { name: new RegExp(equipmentName) });
  await expect(card.locator("img")).toHaveAttribute("src", photo);
  await expect(card).toContainText("Red tag · Quarantined");
  await expect(page.getByRole("button", { name: new RegExp(otherAsset) })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Next equipment", exact: true })).toHaveCount(0);

  await card.focus();
  await page.keyboard.press("Enter");
  await expect(card).toHaveAttribute("aria-pressed", "true");
  const detail = page.getByRole("tabpanel", { name: "Equipment details" });
  await expect(detail.getByText("Expired", { exact: true })).toBeVisible();
  await expect(detail.getByText("Workshop 2")).toBeVisible();
  await expect(detail.getByText("Showcase generator service", { exact: true })).toBeVisible();
  await expect(detail.getByText(certName)).toBeVisible();
  await expect(detail.getByRole("link", { name: "View routine plans" })).toHaveAttribute("href", "/maintenance/plans?asset_id=" + asset.asset_id);


  for (const width of [390, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(card).toBeVisible();
    for (const image of [typeCard.locator("img"), card.locator("img")]) {
      await expect(image).toHaveCSS("object-fit", "contain");
      expect((await image.boundingBox())!.height).toBeGreaterThanOrEqual(140);
    }
    if (width === 1920) {
      expect((await typeCard.locator("img").boundingBox())!.height).toBeGreaterThanOrEqual(200);
    }
    await expect(detail.getByText("Expired", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
  }

  await detail.getByRole("button", { name: "Edit equipment" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: /Serial numbers/ }).fill("SER-01, SER-02, SER-03");
  await dialog.getByLabel("Manufacturer").fill("Porto");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(detail.getByText("SER-02")).toBeVisible();
  await expect(detail).toContainText("Porto");
  const row = detail.getByRole("row").filter({ hasText: certName });
  await row.getByRole("button", { name: "Edit", exact: true }).click();
  await dialog.getByLabel("Certificate name").fill("Stale showcase name");
  await requestMaintenance(request, token, "/certificate/" + certificate.certificate_id, {
    method: "PATCH", data: { maintenance_notes: "Saved from another session", expected_renewal_version: certificate.renewal_version },
  });
  await dialog.getByRole("button", { name: "Save certificate" }).first().click();
  await expect(dialog.getByText("The certificate changed. Reopen it and try again.")).toBeVisible();
  const refreshedCertificates = page.waitForResponse((response) =>
    response.request().method() === "GET" && response.url().includes("/v1/certificates/dashboard?") && response.ok()
  );
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();
  await refreshedCertificates;
  await row.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(dialog.getByRole("textbox", { name: "Maintenance notes" })).toHaveValue("Saved from another session");
  await dialog.getByLabel("Certificate name").fill(certName + " updated");
  await dialog.getByLabel("Certificate number").fill("CERT-022");
  await dialog.getByRole("button", { name: "Save certificate" }).first().click();
  await expect(row.getByText(certName + " updated")).toBeVisible();
  await row.getByRole("button", { name: "Renew" }).click();
  await expect(dialog.getByText("Upload external document")).toBeVisible();
  await expect(dialog.getByText("CERT-022")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Type overview" }).click();
  await expect(page.getByRole("tabpanel").getByText("SER-03")).toBeVisible();
  const search = page.getByRole("searchbox", { name: "Search equipment" });
  await search.fill("missing-serial");
  await expect(page.getByText("No matching equipment")).toBeVisible();
  await search.fill("ser-02");
  await expect(card).toBeVisible();
  await page.getByRole("button", { name: emptyType, exact: true }).click();
  await expect(page.getByRole("heading", { name: "No equipment in this type" })).toBeVisible();
  await expect(page.getByText(/all equipment/i)).toHaveCount(0);
  await page.getByRole("button", { name: "Add equipment" }).click();
  await dialog.getByLabel("Equipment name").fill("Vessel " + suffix);
  await chooseOption(page, dialog.getByTestId("asset-kind-select").getByRole("button"), /Equipment with components/);
  await dialog.getByRole("button", { name: "Add equipment" }).click();
  await expect(detail.getByText("Vessel " + suffix)).toBeVisible();
  await detail.getByText("Components (0)").click();
  await expect(detail.getByRole("button", { name: "Add component" })).toBeVisible();
  await detail.getByRole("button", { name: "Add certificate" }).click();
  await expect(dialog.getByText("Applies to")).toBeVisible();
  await dialog.getByLabel("Certificate name").fill("Vessel inspection");
  await chooseOption(page, dialog.getByRole("button", { name: /Test \/ Certificate type/ }), "Showcase load test " + suffix);
  await dialog.getByLabel("Issuing authority").fill("Inspection office");
  await dialog.getByLabel("Certificate issue date").fill("2026-12-01");
  await dialog.getByRole("button", { name: "Create certificate" }).first().click();
  await expect(detail.getByText("Vessel inspection")).toBeVisible();
  await typeCard.focus();
  await page.keyboard.press("Space");
  await expect(card).toBeVisible();
  await page.goto("/assets/" + asset.asset_id + "/edit");
  await expect(page.getByRole("heading", { name: "Edit equipment", exact: true })).toBeVisible();
  const legacySerials = page.getByRole("textbox", { name: /Serial numbers/ });
  await expect(legacySerials).toHaveValue("SER-01, SER-02, SER-03");
  await legacySerials.fill("SER-01, SER-02, SER-03, SER-04");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(new RegExp("/assets/" + asset.asset_id + "$"));
  await page.goto("/equipment-showcase?equipment_type_id=" + type.equipment_type_id + "&asset=" + asset.asset_id);
  await expect(detail.getByText("SER-04")).toBeVisible();
  await expect(detail.getByText(certName + " updated")).toBeVisible();

  await page.goto("/assets");
  const spreadLink = page.getByRole("link", { name: spreadName, exact: true });
  await expect(spreadLink).toHaveAttribute("href", "/assets/" + spread.asset_id);
  await expect(page.getByRole("link", { name: equipmentName, exact: true })).toHaveCount(0);
  await expect(page.getByText(otherAsset)).toHaveCount(0);
  const unclassifiedButton = page.getByRole("button", { name: "View unclassified equipment" });
  await expect(unclassifiedButton).toHaveCount(0);
  await page.getByRole("link", { name: "Equipment Showcase", exact: true }).click();
  await unclassifiedButton.click();
  const assignmentDialog = page.getByRole("dialog", { name: "Unclassified equipment", exact: true });
  await assignmentDialog.getByRole("searchbox").fill(otherAsset);
  const unclassified = assignmentDialog.getByRole("row").filter({ hasText: otherAsset });
  await chooseOption(page, unclassified.getByRole("button", { name: /Equipment type|Choose a type/ }), "Diving Systems");
  await unclassified.getByRole("button", { name: "Assign" }).click();
  await expect(unclassified).toHaveCount(0);
  await assignmentDialog.getByRole("button", { name: "Close unclassified equipment" }).click();
  await expect(assignmentDialog).toBeHidden();
  await page.getByRole("link", { name: "Diving Systems", exact: true }).click();
  await expect(page.getByRole("link", { name: otherAsset, exact: true })).toBeVisible();

  const assetList = new RegExp("/v1/assets\\?.*equipment_type_id=" + type.equipment_type_id);
  await page.route(assetList, (route) => route.fulfill({ status: 503, json: { error: "Fixture interruption" } }));
  await page.goto("/equipment-showcase?equipment_type_id=" + type.equipment_type_id);
  await expect(page.getByText("The equipment list could not be loaded.")).toBeVisible();
  await page.unroute(assetList);
  await page.getByRole("button", { name: "Retry equipment", exact: true }).click();
  await expect(page.getByRole("button", { name: new RegExp(equipmentName) })).toBeVisible();

  const catalog = [individualType, emptyType, "Generators", "Hydraulic Equipment"].map((name, index) => ({
    equipment_type_id: index === 0 ? type.equipment_type_id : "fixture-" + index,
    equipment_type_name: name, photo: cover,
  }));
  await page.route("**/v1/equipment-showcase/types", (route) => route.fulfill({ json: catalog }));
  await page.goto("/equipment-showcase?equipment_type_id=removed");
  await expect(typeCard).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Hydraulic Equipment" })).toBeInViewport({ ratio: 0.99 });
  await expect(page.getByRole("button", { name: "Next equipment types" })).toHaveCount(0);
  await expect(card).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("showcase-desktop.png") });

  catalog.splice(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(typeCard).toHaveAttribute("aria-pressed", "true");
  await expect(card).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("showcase-mobile.png") });

  catalog.length = 0;
  await page.reload();
  await expect(page.getByRole("heading", { name: "No equipment types available" })).toBeVisible();
  await expect(page.getByRole("link", { name: "View in Asset Directory" })).toHaveCount(0);
});


test("opens the selected dashboard equipment in its own workspace", async ({ page, request }) => {
  const token = await signInForMaintenance(page);
  const suffix = Date.now();
  const type = await requestMaintenance<{ equipment_type_id: string }>(request, token, "/equipment-type", {
    method: "POST", status: 201, data: { equipment_type_name: "Dashboard shackles " + suffix, sort_order: 400 },
  });
  const systems = await requestMaintenance<{ data: { equipment_type_id: string; equipment_type_name: string }[] }>(
    request, token, "/equipment-types?search=Diving%20Systems",
  );
  const systemType = systems.data.find((item) => item.equipment_type_name === "Diving Systems")!;
  async function create(name: string, equipment_type_id?: string) {
    return requestMaintenance<{ asset_id: string }>(request, token, "/asset", {
      method: "POST", status: 201, data: { name, status: "ACTIVE", equipment_type_id },
    });
  }
  const equipmentName = "Dashboard selected shackle " + suffix;
  const divingName = "Dashboard dive spread " + suffix;
  const unknownName = "Dashboard unclassified " + suffix;
  const testType = await requestMaintenance<{ test_id: string }>(request, token, "/test-type", {
    method: "POST", status: 201, data: { test_name: "Dashboard equipment test " + suffix, validity_duration: 12, requires_renewal: true },
  });
  const equipment = await requestMaintenance<{ asset_id: string }>(request, token, "/asset", {
    method: "POST", status: 201, data: {
      name: equipmentName, status: "ACTIVE", asset_kind: "SINGLE_EQUIPMENT",
      single_equipment: { equipment_type_id: type.equipment_type_id, test_type_ids: [testType.test_id] },
    },
  });
  for (let i = 0; i < 18; i++) await create("Later shackle " + suffix + "-" + i, type.equipment_type_id);
  const diving = await create(divingName, systemType.equipment_type_id);
  const unclassifiedAsset = await create(unknownName);
  async function select(name: string) {
    await page.goto("/dashboard");
    await page.getByRole("button", { name: /Select asset/ }).click();
    const picker = page.getByRole("dialog", { name: /Select asset/ });
    await picker.getByRole("combobox", { name: "Filter options" }).fill(name);
    await picker.getByRole("option", { name: new RegExp(name) }).click();
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  }
  const singleEquipmentEndpoint = "**/v1/asset/" + equipment.asset_id + "/single-equipment";
  await page.route(singleEquipmentEndpoint, (route) => route.fulfill({
    status: 503, json: { error: "Temporary equipment lookup failure" },
  }));
  await select(equipmentName);
  const retryWorkspace = page.getByRole("button", { name: "Retry workspace" });
  await expect(retryWorkspace).toBeVisible();
  await expect(page.getByRole("heading", { name: equipmentName, exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "More asset actions" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Certificate status" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open workspace" })).toHaveCount(0);
  await page.unroute(singleEquipmentEndpoint);
  await retryWorkspace.click();
  await page.getByRole("link", { name: "Open workspace" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/equipment-showcase" &&
    url.searchParams.get("equipment_type_id") === type.equipment_type_id && url.searchParams.get("asset") === equipment.asset_id);
  await expect(page.getByRole("tabpanel", { name: "Equipment details" })).toBeVisible();

  await select(equipmentName);
  await page.getByRole("button", { name: "More asset actions" }).click();
  await page.getByText("Edit asset", { exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/assets/" + equipment.asset_id + "/edit");

  await select(divingName);
  await page.getByRole("link", { name: "Open workspace" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/assets/" + diving.asset_id);

  await select(unknownName);
  await page.getByRole("link", { name: "Open workspace" }).click();
  const assignment = page.getByRole("dialog", { name: "Unclassified equipment" });
  await assignment.getByRole("searchbox", { name: "Search unclassified assets" }).fill(unknownName);
  const unclassifiedRow = assignment.getByRole("row").filter({ hasText: unknownName });
  await unclassifiedRow.getByRole("button", { name: /Equipment type|Choose a type/ }).click();
  await page.getByRole("combobox", { name: "Filter options" }).fill("Dashboard shackles " + suffix);
  await page.getByRole("option", { name: "Dashboard shackles " + suffix, exact: true }).click();
  await unclassifiedRow.getByRole("button", { name: "Assign", exact: true }).click();
  await expect(page.getByText("Classification saved", { exact: true })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === "/dashboard");
  await page.getByRole("link", { name: "Open workspace" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/equipment-showcase" &&
    url.searchParams.get("equipment_type_id") === type.equipment_type_id && url.searchParams.get("asset") === unclassifiedAsset.asset_id);
  await expect(assignment).toBeHidden();
  await expect(page.getByRole("tabpanel", { name: "Equipment details" })).toBeVisible();

  await page.getByRole("tab", { name: "Type overview" }).click();
  await expect(page).toHaveURL((url) => url.searchParams.get("view") === "overview");
  await page.getByRole("button", { name: "View unclassified equipment" }).click();
  await expect(assignment).toBeVisible();
  await page.goBack();
  await expect(assignment).toBeHidden();
  await page.goForward();
  await expect(assignment).toBeVisible();
  await assignment.getByRole("button", { name: "Close unclassified equipment" }).click();
  await expect(assignment).toBeHidden();
  await expect(page).toHaveURL((url) => !url.searchParams.has("unclassified") &&
    url.searchParams.get("view") === "overview" && url.searchParams.get("asset") === unclassifiedAsset.asset_id);
});
