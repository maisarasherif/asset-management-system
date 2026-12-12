import { expect, test } from "@playwright/test";
import { chooseOption, requestMaintenance, signInForMaintenance } from "../support/maintenance-playwright";

test("browses equipment, verifies status and deadlines, and carries the type into Asset Directory", async ({ page, request }) => {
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
  const certificate = await requestMaintenance<{ certificate_id: string }>(request, token, "/certificate", {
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
  await expect(detail.getByText("Certificate overdue", { exact: true })).toBeVisible();
  await expect(detail.getByText("Workshop 2")).toBeVisible();
  await expect(detail.getByText("Showcase generator service", { exact: true })).toBeVisible();
  await expect(detail.getByRole("link", { name: "View certificate" })).toHaveAttribute("href",
    "/assets/" + asset.asset_id + "/components/" + bridge.self_component_id + "/certificates/" + certificate.certificate_id);
  await expect(detail.getByRole("link", { name: "View routine plans" })).toHaveAttribute("href", "/maintenance/plans?asset_id=" + asset.asset_id);
  await expect(detail.getByRole("link", { name: "Open workspace" })).toHaveAttribute("href", "/assets/" + asset.asset_id);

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
    await expect(detail.getByText("Certificate overdue", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
  }

  await page.getByRole("link", { name: "View in Asset Directory", exact: true }).click();
  await expect(page).toHaveURL(new RegExp("/assets\\?equipment_type_id=" + type.equipment_type_id + "&scope=SHOWCASE"));
  await expect(page.getByRole("button", { name: /Equipment type/ })).toContainText(individualType);
  const searchResponse = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === "/v1/assets" && url.searchParams.get("equipment_type_id") === type.equipment_type_id &&
      url.searchParams.get("scope") === "SHOWCASE" &&
      url.searchParams.get("search") === asset.display_id && response.ok();
  });
  await page.getByRole("searchbox", { name: "Search assets" }).fill(asset.display_id);
  await searchResponse;
  await expect(page.getByRole("link", { name: equipmentName, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: otherAsset, exact: true })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole("tabpanel", { name: "Equipment details" }).getByRole("heading", { name: equipmentName })).toBeVisible();

  await page.getByRole("button", { name: emptyType, exact: true }).click();
  await expect(page.getByRole("heading", { name: "No equipment in this type" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open workspace" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "View in Asset Directory" })).toHaveAttribute("href", "/assets?equipment_type_id=" + empty.equipment_type_id + "&scope=SHOWCASE");
  await expect(page.getByText(/all equipment/i)).toHaveCount(0);
  await typeCard.focus();
  await page.keyboard.press("Space");
  await expect(page.getByRole("link", { name: "View in Asset Directory" })).toHaveAttribute("href", "/assets?equipment_type_id=" + type.equipment_type_id + "&scope=SHOWCASE");
  await page.getByRole("link", { name: "View in Asset Directory" }).click();
  await expect(page.getByRole("link", { name: equipmentName, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: spreadName, exact: true })).toHaveCount(0);
  await chooseOption(page, page.getByRole("button", { name: /Equipment type/ }), "Diving Systems");
  await expect(page).toHaveURL(new RegExp("/assets\\?equipment_type_id=" + systemsType!.equipment_type_id + "$"));
  await expect(page.getByRole("link", { name: spreadName, exact: true })).toHaveAttribute("href", "/assets/" + spread.asset_id);
  await expect(page.getByRole("link", { name: equipmentName, exact: true })).toHaveCount(0);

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
