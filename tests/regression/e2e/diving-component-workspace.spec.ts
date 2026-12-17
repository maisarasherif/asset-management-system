import { expect, test } from "@playwright/test";
import { requestMaintenance, signInForMaintenance } from "../support/maintenance-playwright";

test("keeps the diving component workspace focused and returns staff to the exact asset record", async ({ browser, page, request }) => {
  const token = await signInForMaintenance(page);
  const suffix = Date.now();
  const name = "Workspace diving system " + suffix;
  const fieldValues = ["Workshop West", "DS-" + suffix, "Test Marine", "Model 7X", "Test class"];
  const datasheet = "https://example.invalid/system.pdf";
  const projectName = "Workspace fixture project " + suffix;
  const project = await requestMaintenance<{ project_id: string }>(request, token, "/project", {
    method: "POST", status: 201, data: { project_name: projectName, status: "ACTIVE" },
  });
  const types = await requestMaintenance<{ data: { equipment_type_id: string; equipment_type_name: string }[] }>(
    request, token, "/equipment-types?search=Diving%20Systems",
  );
  const divingType = types.data.find(({ equipment_type_name }) => equipment_type_name === "Diving Systems");
  expect(divingType).toBeDefined();
  const asset = await requestMaintenance<{ asset_id: string }>(request, token, "/asset", {
    method: "POST", status: 201, data: {
      name, status: "ACTIVE", equipment_type_id: divingType!.equipment_type_id, datasheet,
      assigned_project_id: project.project_id, location: fieldValues[0], serial_numbers: fieldValues[1], manufacturer: fieldValues[2],
      model: fieldValues[3], system_class: fieldValues[4],
    },
  });
  const other = await requestMaintenance<{ asset_id: string }>(request, token, "/asset", {
    method: "POST", status: 201, data: { name: "Other system " + suffix, status: "ACTIVE", equipment_type_id: divingType!.equipment_type_id },
  });
  const offRegister = await requestMaintenance<{ asset_id: string }>(request, token, "/asset", {
    method: "POST", status: 201, data: { name: "Unclassified asset " + suffix, status: "ACTIVE" },
  });
  const scope = await requestMaintenance<{ scope_id: string }>(request, token, "/catalog-scopes/default");
  const sortOrder = Math.floor(suffix / 1000);
  const main = await requestMaintenance<{ main_category_id: string }>(request, token, `/catalog-scope/${scope.scope_id}/main-category`, {
    method: "POST", status: 201, data: { main_category_name: "Workspace main " + suffix, sort_order: sortOrder },
  });
  const category = await requestMaintenance<{ category_id: string; scope_category_id: string }>(request, token, `/catalog-scope/${scope.scope_id}/category`, {
    method: "POST", status: 201, data: { main_category_id: main.main_category_id, category_name: "Workspace category " + suffix, sort_order: sortOrder },
  });
  const componentName = "Fixture dive control panel";
  const component = await requestMaintenance<{ component_id: string }>(request, token, "/component", {
    method: "POST", status: 201, data: {
      asset_id: asset.asset_id, category_id: category.category_id, scope_category_id: category.scope_category_id, name: componentName, safety_critical: "NO",
    },
  });

  const testType = await requestMaintenance<{ test_id: string }>(request, token, "/test-type", {
    method: "POST", status: 201, data: { test_name: "Workspace inspection " + suffix, validity_duration: 12, requires_renewal: true },
  });
  const certificateName = "Workspace inspection certificate";
  await requestMaintenance(request, token, "/certificate", {
    method: "POST", status: 201, data: {
      component_id: component.component_id, test_id: testType.test_id, certificate_name: certificateName,
      issuing_authority: "Isolated test lab", issue_date: new Date(suffix - 86400000).toISOString(),
      expiry_date: new Date(suffix + 30 * 86400000).toISOString(),
    },
  });

  const assetPath = "/assets/" + asset.asset_id;
  const recordPath = "/assets?asset_id=" + asset.asset_id;
  const record = page.locator(".asset-directory-card").filter({ hasText: name });
  await page.getByRole("link", { name: "Diving Systems", exact: true }).click();
  await record.getByRole("button", { name: "Open workspace", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === assetPath && url.searchParams.get("component") === component.component_id);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(name);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Available");
  await expect(page.locator(".asset-context-strip")).toHaveCount(0);
  const nav = page.locator(".asset-workspace-grid__nav");
  const detail = page.locator(".asset-workspace-grid__detail");
  await expect(nav).toContainText(componentName);
  await expect(detail).toContainText(componentName);
  await expect(detail.getByRole("heading", { name: "Certificates" })).toBeVisible();
  await expect(detail.getByRole("link", { name: certificateName })).toBeVisible();
  expect(Math.abs((await nav.boundingBox())!.y - (await detail.boundingBox())!.y)).toBeLessThanOrEqual(1);
  await expect(page.getByRole("button", { name: "Add component", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "More actions", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "View work orders" })).toHaveAttribute("href", "/work-orders?asset_id=" + asset.asset_id);
  await expect(page.getByRole("menuitem", { name: "Open datasheet" })).toHaveAttribute("href", datasheet);
  await expect(page.getByRole("menuitem", { name: /Edit (system|asset)/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Back to asset", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname + url.search === recordPath);
  await expect(page.locator(".asset-directory-card")).toHaveCount(1);
  for (const value of [...fieldValues, projectName]) await expect(record).toContainText(value);
  await expect(record.getByRole("button", { name: "Edit system", exact: true })).toBeVisible();
  await record.getByRole("button", { name: "Open workspace", exact: true }).click();
  await page.getByRole("button", { name: "Open dashboard", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/assets?asset_id=" + offRegister.asset_id);
  await expect(page.getByText("Diving system not found", { exact: true })).toBeVisible();
  await expect(page.locator(".asset-directory-card")).toHaveCount(0);

  const credentials = { email: "workspace-staff-" + suffix + "@example.invalid", password: "WorkspaceTest123!" };
  await requestMaintenance(request, token, "/user", {
    method: "POST", status: 201, data: { ...credentials, first_name: "Workspace", last_name: "Staff", role: "USER", status: "ACTIVE" },
  });
  const employee = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const staff = await employee.newPage();
    await signInForMaintenance(staff, credentials);
    // Direct entry must not depend on the prior page or its selected dashboard asset.
    await staff.goto(assetPath);
    await expect(staff.getByRole("heading", { level: 1 })).toContainText(name);
    await expect(staff.getByRole("button", { name: "Add component", exact: true })).toHaveCount(0);
    await staff.getByRole("button", { name: "Back to asset", exact: true }).click();
    await expect(staff).toHaveURL((url) => url.pathname + url.search === recordPath);
    const staffRecord = staff.locator(".asset-directory-card");
    await expect(staffRecord).toHaveCount(1);
    await expect(staffRecord).toContainText(fieldValues[1]);
    await expect(staffRecord.getByRole("button", { name: "Edit system", exact: true })).toHaveCount(0);
    await staff.reload();
    await expect(staffRecord).toContainText(name);
    await staff.getByRole("button", { name: "All diving systems" }).click();
    await expect(staff).toHaveURL(/\/assets$/);
    await expect(staff.locator(".asset-directory-card").getByRole("link", { name: "Other system " + suffix })).toHaveAttribute("href", "/assets/" + other.asset_id);
  } finally {
    await employee.close();
  }
});
