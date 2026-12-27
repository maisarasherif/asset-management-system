import {
  expect,
  request as playwrightRequest,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { requestMaintenance, signInForMaintenance } from "../support/maintenance-playwright";

const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || "http://127.0.0.1:8080/v1";
const ADMIN_EMAIL = process.env.PLAYWRIGHT_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.PLAYWRIGHT_ADMIN_PASSWORD;

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function loginApi(request: APIRequestContext) {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error(
      "PLAYWRIGHT_ADMIN_EMAIL and PLAYWRIGHT_ADMIN_PASSWORD must be set to run E2E tests."
    );
  }

  const response = await request.post(`${API_BASE_URL}/login`, {
    data: {
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
    },
  });

  expect(response.ok()).toBeTruthy();

  const body = (await response.json()) as { token: string };
  return body.token;
}

async function getTemplates(request: APIRequestContext, token: string) {
  const response = await request.get(`${API_BASE_URL}/templates`, {
    headers: { Authorization: `Bearer ${token}` },
    timeout: 10_000,
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as Array<{ template_id: string; template_name: string }>;
}

async function getPaginated<T>(request: APIRequestContext, token: string, path: string) {
  const response = await request.get(`${API_BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    timeout: 10_000,
  });
  expect(response.ok()).toBeTruthy();
  const body = (await response.json()) as { data: T[] };
  return body.data;
}

async function getTestTypes(request: APIRequestContext, token: string) {
  const response = await request.get(`${API_BASE_URL}/test-types`, {
    headers: { Authorization: `Bearer ${token}` },
    timeout: 10_000,
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as Array<{ test_id: string; test_name: string }>;
}

async function getTemplateConfiguration(
  request: APIRequestContext,
  token: string,
  templateId: string
) {
  const response = await request.get(`${API_BASE_URL}/template/${templateId}/configuration`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as Array<{
    name: string;
    tests: Array<{
      test_id: string;
      test_name: string;
      competency_category_ids: string[];
      allowed_competency_categories: Array<{ competency_category_id: string; active: boolean }>;
    }>;
  }>;
}

async function deleteIfPresent(
  request: APIRequestContext,
  token: string,
  path: string
) {
  const response = await request.delete(`${API_BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    timeout: 10_000,
  });

  expect([200, 404]).toContain(response.status());
}

async function cleanupByName(
  request: APIRequestContext,
  token: string,
  names: {
    templateName: string;
    testName: string;
    categoryName: string;
    mainCategoryName: string;
  },
  alternateScopeId?: string,
  alternateCatalogPaths: string[] = [],
) {
  const templates = await getTemplates(request, token);
  const template = templates.find((item) => item.template_name === names.templateName);
  if (template) {
    await deleteIfPresent(request, token, `/template/${template.template_id}`);
  }

  const testTypes = await getTestTypes(request, token);
  const testType = testTypes.find((item) => item.test_name === names.testName);
  if (testType) {
    await deleteIfPresent(request, token, `/test-type/${testType.test_id}`);
  }
  if (alternateScopeId) {
    await deleteIfPresent(request, token, `/catalog-scope/${alternateScopeId}`);
  }
  for (const path of alternateCatalogPaths) {
    await deleteIfPresent(request, token, path);
  }

  const scopesResponse = await request.get(`${API_BASE_URL}/catalog-scopes`, {
    headers: { Authorization: `Bearer ${token}` },
    timeout: 10_000,
  });
  if (scopesResponse.ok()) {
    const scopes = (await scopesResponse.json()) as Array<{ scope_id: string }>;
    for (const scope of scopes) {
      const scopeCategories = await getPaginated<{
        scope_category_id: string;
        category_name: string;
      }>(request, token, `/catalog-scope/${scope.scope_id}/categories?page=1&limit=200`);
      const scopeCategory = scopeCategories.find(
        (item) => item.category_name === names.categoryName
      );
      if (scopeCategory) {
        await deleteIfPresent(
          request,
          token,
          `/catalog-scope-category/${scopeCategory.scope_category_id}`
        );
      }

      const scopeMainCategories = await getPaginated<{
        scope_main_category_id: string;
        main_category_name: string;
      }>(request, token, `/catalog-scope/${scope.scope_id}/main-categories?page=1&limit=200`);
      const scopeMainCategory = scopeMainCategories.find(
        (item) => item.main_category_name === names.mainCategoryName
      );
      if (scopeMainCategory) {
        await deleteIfPresent(
          request,
          token,
          `/catalog-scope-main-category/${scopeMainCategory.scope_main_category_id}`
        );
      }
    }
  }

  const categories = await getPaginated<{ category_id: string; category_name: string }>(
    request,
    token,
    "/categories?page=1&limit=200"
  );
  const category = categories.find((item) => item.category_name === names.categoryName);
  if (category) {
    await deleteIfPresent(request, token, `/category/${category.category_id}`);
  }

  const mainCategories = await getPaginated<
    { main_category_id: string; main_category_name: string }
  >(request, token, "/main-categories?page=1&limit=200");
  const mainCategory = mainCategories.find(
    (item) => item.main_category_name === names.mainCategoryName
  );
  if (mainCategory) {
    await deleteIfPresent(request, token, `/main-category/${mainCategory.main_category_id}`);
  }
}

async function selectCloudscapeOption(page: Page, testId: string, optionText: string) {
  const container = page.getByTestId(testId);
  await expect(container).toBeVisible();

  const trigger = container.locator("button,[role='combobox'],input").first();
  await trigger.click();

  await page.getByRole("option", {
    name: new RegExp(`^${escapeRegExp(optionText)}(?:$|\\s)`),
  }).click({ timeout: 10_000 });
}

async function selectCloudscapeMultiOption(page: Page, testId: string, optionText: string) {
  await selectCloudscapeOption(page, testId, optionText);
  await page.keyboard.press("Escape");
}

test.describe("template and catalog browser flow", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "Set PLAYWRIGHT_ADMIN_EMAIL and PLAYWRIGHT_ADMIN_PASSWORD to run E2E tests."
  );

  test("an existing asset stays editable after its source template is deleted", async ({ page, request }) => {
    const token = await signInForMaintenance(page);
    const suffix = Date.now();
    const catalog = await requestMaintenance<{ scope_id: string }>(request, token, "/catalog-scope", {
      method: "POST", status: 201, data: { scope_name: `Detachment catalog ${suffix}` },
    });
    const scope = `/catalog-scope/${catalog.scope_id}`;
    const main = await requestMaintenance<{ main_category_id: string }>(request, token, scope + "/main-category", {
      method: "POST", status: 201, data: { main_category_name: `Detachment parent ${suffix}`, sort_order: 1 },
    });
    const category = await requestMaintenance<{ category_id: string; scope_category_id: string }>(request, token, scope + "/category", {
      method: "POST", status: 201,
      data: { main_category_id: main.main_category_id, category_name: `Detachment child ${suffix}`, sort_order: 1 },
    });
    const template = await requestMaintenance<{ template_id: string }>(request, token, "/template", {
      method: "POST", status: 201, data: { template_name: `Detachment template ${suffix}` },
    });
    const testType = await requestMaintenance<{ test_id: string }>(request, token, "/test-type", {
      method: "POST", status: 201, data: { test_name: `Load Test ${suffix}`, validity_duration: 12 },
    });
    const templatePath = `/template/${template.template_id}`;
    await requestMaintenance(request, token, templatePath + "/configuration", {
      method: "PUT",
      data: { version: 1, components: [{ ...category, name: "Copied component", safety_critical: "NO", test_ids: [testType.test_id] }] },
    });
    const assetName = `Detached asset ${suffix}`;
    const asset = await requestMaintenance<{ asset_id: string }>(request, token, "/asset", {
      method: "POST", status: 201, data: { name: assetName, status: "ACTIVE", template_id: template.template_id },
    });
    await requestMaintenance(request, token, templatePath, { method: "DELETE" });

    await page.goto(`/assets/${asset.asset_id}/edit`);
    await expect(page.getByRole("heading", { name: "Edit system" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Asset template/ })).toHaveCount(0);
    await page.getByLabel("Asset name").fill(assetName + " edited");
    const saved = page.waitForResponse(response =>
      response.url() === `${API_BASE_URL}/asset/${asset.asset_id}` && response.request().method() === "PUT");
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    expect((await saved).status()).toBe(200);

    const components = await getPaginated<{ component_id: string; name: string }>(
      request, token, `/components/asset/${asset.asset_id}`);
    expect(components.map(({ name }) => name)).toEqual(["Copied component"]);
    const certificates = await getPaginated<{ test_id: string; status: string }>(
      request, token, `/certificates/component/${components[0].component_id}`);
    expect(certificates).toMatchObject([{ test_id: testType.test_id, status: "PENDING" }]);
  });

  test("equipment created from an intentionally empty template opens without component slots", async ({ page, request }) => {
    const token = await signInForMaintenance(page);
    const name = `Empty template equipment ${Date.now()}`;
    const template = await requestMaintenance<{ template_id: string }>(request, token, "/template", {
      method: "POST", status: 201, data: { template_name: name },
    });
    expect(await getTemplateConfiguration(request, token, template.template_id)).toEqual([]);
    const asset = await requestMaintenance<{ asset_id: string }>(request, token, "/asset", {
      method: "POST", status: 201, data: { name, status: "ACTIVE", template_id: template.template_id },
    });
    await page.goto(`/assets/${asset.asset_id}`);
    await expect(page.getByRole("heading", { level: 1 }).filter({ hasText: name })).toBeVisible();
    await expect(page.getByRole("heading", { name: "No components in this asset", exact: true })).toBeVisible();
    expect(await getPaginated(request, token, `/components/asset/${asset.asset_id}?component_kind=NORMAL`)).toEqual([]);
  });

  test("catalog save conflict leaves the shared name unchanged", async ({ page, request }) => {
    const token = await signInForMaintenance(page);
    const suffix = Date.now();
    const sourceName = `Original catalog ${suffix}`;
    const copyName = `Copy catalog ${suffix}`;
    const originalName = `Shared main category ${suffix}`;
    const newName = `Renamed main category ${suffix}`;
    const { scope_id } = await requestMaintenance<{ scope_id: string }>(request, token, "/catalog-scope", {
      method: "POST", status: 201, data: { scope_name: sourceName },
    });
    for (const [name, sortOrder] of [[originalName, 1], [`Other main category ${suffix}`, 2]] as const) {
      await requestMaintenance(request, token, `/catalog-scope/${scope_id}/main-category`, {
        method: "POST", status: 201, data: { main_category_name: name, sort_order: sortOrder },
      });
    }
    await requestMaintenance(request, token, `/catalog-scope/${scope_id}/duplicate`, {
      method: "POST", status: 201, data: { scope_name: copyName },
    });
    await page.goto("/catalog");

    async function selectCatalog(name: string) {
      await page.getByRole("button", { name: /^Selected scope/ }).click();
      await page.getByRole("option", { name: new RegExp(`^${escapeRegExp(name)}(?:$|\\s)`) }).click();
    }
    function row(name: string) {
      return page.getByRole("row").filter({ has: page.getByRole("cell", { name, exact: true }) });
    }
    async function editSharedCategory(sortOrder: string) {
      await row(originalName).getByRole("button", { name: "Edit", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Edit main category" });
      await expect(dialog.getByText("Renaming this main category updates its name in every catalog that uses it.")).toBeVisible();
      await dialog.getByLabel("Main category name").fill(newName);
      await dialog.getByLabel("Main category order").fill(sortOrder);
      await dialog.getByRole("button", { name: "Save changes" }).click();
      return dialog;
    }

    await selectCatalog(copyName);
    const rejected = await editSharedCategory("2");
    await expect(rejected.getByText("main category order already exists in this catalog scope", { exact: true })).toBeVisible();
    await page.reload();
    for (const name of [copyName, sourceName]) {
      await selectCatalog(name);
      await expect(row(originalName).getByRole("cell", { name: "1", exact: true })).toBeVisible();
      await expect(row(newName)).toHaveCount(0);
    }

    await selectCatalog(copyName);
    const accepted = await editSharedCategory("3");
    await expect(accepted).toBeHidden();
    await expect(row(newName).getByRole("cell", { name: "3", exact: true })).toBeVisible();
    await selectCatalog(sourceName);
    await expect(row(newName).getByRole("cell", { name: "1", exact: true })).toBeVisible();
  });

  test("asset workspace groups components in the configured catalog order", async ({ page, request }) => {
    const token = await signInForMaintenance(page);
    const suffix = Date.now();
    const { scope_id } = await requestMaintenance<{ scope_id: string }>(request, token, "/catalog-scope", {
      method: "POST", status: 201, data: { scope_name: `PW Workspace ${suffix}` },
    });
    const scopePath = `/catalog-scope/${scope_id}`;
    const addParent = (name: string, sort_order: number) => requestMaintenance<{ main_category_id: string }>(
      request, token, `${scopePath}/main-category`, {
        method: "POST", status: 201, data: { main_category_name: name, sort_order },
      });
    const later = `A later group ${suffix}`;
    const earlier = `Z earlier group ${suffix}`;
    const other = await addParent(later, 2);
    const priority = await addParent(earlier, 1);
    const categories = [
      { parent: priority, name: `Z first category ${suffix}`, order: 1 },
      { parent: other, name: `A later category ${suffix}`, order: 1 },
      { parent: priority, name: `M second category ${suffix}`, order: 2 },
    ];
    const assetName = `PW ordered workspace ${suffix}`;
    const asset = await requestMaintenance<{ asset_id: string; display_id: string }>(request, token, "/asset", {
      method: "POST", status: 201, data: { name: assetName, status: "ACTIVE", location: "Test workshop" },
    });
    const mappings: string[] = [];
    const componentIds: string[] = [];
    for (const { parent, name, order } of categories) {
      const mapping = await requestMaintenance<{ category_id: string; scope_category_id: string }>(request, token, `${scopePath}/category`, {
        method: "POST", status: 201, data: { main_category_id: parent.main_category_id, category_name: name, sort_order: order },
      });
      const addComponent = (name: string) => requestMaintenance<{ component_id: string }>(request, token, "/component", {
        method: "POST", status: 201, data: { category_id: mapping.category_id, scope_category_id: mapping.scope_category_id,
          asset_id: asset.asset_id, name, safety_critical: "NO" },
      });
      if (name === categories[0].name) {
        for (let index = 1; index <= 20; index++) {
          await addComponent(`Additional workspace component ${index}`);
        }
      }
      const component = await addComponent(`Component for ${name}`);
      mappings.push(mapping.scope_category_id);
      componentIds.push(component.component_id);
    }
    const certName = `PW visual examination and function test ${suffix}`;
    const testTypeName = `PW workspace test ${suffix}`;
    const testType = await requestMaintenance<{ test_id: string }>(request, token, "/test-type", {
      method: "POST", status: 201, data: { test_name: testTypeName, validity_duration: 6, requires_renewal: true },
    });
    await requestMaintenance(request, token, "/certificate", {
      method: "POST", status: 201, data: { component_id: componentIds[0], test_id: testType.test_id,
        certificate_name: certName, issuing_authority: "Workspace test lab",
        issue_date: new Date(suffix - 86_400_000).toISOString(), expiry_date: new Date(suffix + 90 * 86_400_000).toISOString() },
    });

    const componentListPath = `/v1/components/asset/${asset.asset_id}`;
    const componentRequests: URLSearchParams[] = [];
    const categoryPageRequests: string[] = [];
    const typeSearchRequests: string[] = [];
    page.on("request", (event) => {
      const url = new URL(event.url());
      if (event.method() !== "GET") return;
      if (url.pathname.endsWith(componentListPath)) componentRequests.push(url.searchParams);
      if (url.pathname.endsWith(`${scopePath}/categories`) && url.searchParams.get("limit") === "100") {
        categoryPageRequests.push(url.searchParams.get("page")!);
      }
      if (url.pathname.endsWith("/test-types/search") && url.searchParams.get("search") === testTypeName) {
        typeSearchRequests.push(event.url());
      }
    });
    await page.goto(`/assets/${asset.asset_id}?components.page=2`);
    await expect(page.getByRole("heading", { name: assetName, exact: true })).toBeVisible();
    const picker = page.locator(".asset-workspace-grid__nav");
    await expect(picker.getByRole("heading", { level: 3 })).toHaveText([earlier, later]);
    const categoryOrder = [categories[0].name, categories[2].name, categories[1].name];
    const mainBranch = picker.getByRole("button", { name: earlier, exact: true });
    const laterBranch = picker.getByRole("button", { name: later, exact: true });
    const firstBranch = picker.getByRole("button", { name: categories[0].name, exact: true });
    const secondBranch = picker.getByRole("button", { name: categories[2].name, exact: true });
    await expect(mainBranch).toHaveAttribute("aria-expanded", "true");
    await expect(laterBranch).toHaveAttribute("aria-expanded", "false");
    await expect(firstBranch).toHaveAttribute("aria-expanded", "true");
    await expect(secondBranch).toHaveAttribute("aria-expanded", "false");
    expect(await mainBranch.evaluate((element) => getComputedStyle(element).color))
      .not.toBe(await firstBranch.evaluate((element) => getComputedStyle(element).color));
    await expect(picker.getByRole("button", { name: new RegExp(`^Component for ${categories[0].name}`) })).toHaveAttribute("aria-pressed", "true");
    await expect(picker.locator(".component-list-item")).toHaveCount(21);
    await expect(picker.getByRole("button", { name: /^Additional workspace component 1\b/ })).toBeVisible();
    await expect(picker.getByRole("button", { name: /^[123]$/ })).toHaveCount(0);
    await expect(page).not.toHaveURL(/components\.page=/);
    const componentTree = picker.getByRole("region", { name: "Component categories" });
    expect(await componentTree.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
    expect(componentRequests.filter((query) => !query.has("category_id")).map((query) => query.get("limit"))).toEqual(["1"]);
    expect(componentRequests.filter((query) => query.has("category_id")).map((query) => query.get("category_id"))).toEqual([mappings[0]]);
    await expect(page.getByRole("heading", { name: `Component for ${categories[0].name}` })).toBeVisible();
    await expect(page.getByText(`${earlier} › ${categories[0].name}`, { exact: true })).toBeVisible();
    await expect(page.getByText(`${asset.display_id} - Test workshop`, { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Update working hours" })).toHaveCount(0);
    await expect(page.getByText("Routine maintenance", { exact: true })).toHaveCount(0);

    const filterButton = picker.getByRole("button", { name: "Component filters", exact: true });
    const certificatePanel = page.locator(".asset-workspace-certificates");
    for (const width of [390, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(filterButton).toBeVisible();
      const filterBounds = (await filterButton.boundingBox())!;
      const panelBounds = (await picker.boundingBox())!;
      const groupBounds = (await picker.getByRole("heading", { name: earlier, exact: true }).boundingBox())!;
      expect(filterBounds.x + filterBounds.width).toBeLessThanOrEqual(panelBounds.x + panelBounds.width);
      expect(groupBounds.y).toBeGreaterThan(filterBounds.y + filterBounds.height);
      await expect(certificatePanel.getByRole("link", { name: certName, exact: true })).toBeVisible();
      if (width === 390) {
        await expect(certificatePanel.getByRole("table")).toHaveCount(0);
      }
      if (width >= 1440) {
        const workspace = page.locator(".asset-workspace");
        const sidebar = page.locator(".brand-sidebar");
        await expect.poll(async () => (await picker.boundingBox())?.width).toBe(width === 1920 ? 352 : 336);
        const workspaceBounds = (await workspace.boundingBox())!;
        if (width === 1920) expect(workspaceBounds.width).toBeGreaterThan(1500);
        const sidebarBounds = (await sidebar.boundingBox())!;
        expect(workspaceBounds.x - (sidebarBounds.x + sidebarBounds.width)).toBeLessThan(60);
        expect(width - (workspaceBounds.x + workspaceBounds.width)).toBeLessThan(60);
      }
    }

    const certificateTable = certificatePanel.getByRole("table", { name: "Certificates", exact: true });
    await expect(certificateTable.getByRole("columnheader")).toHaveText(["Certificate", "Validity", "Expiry", "File"]);
    const tableBounds = (await certificateTable.boundingBox())!;
    const certificateBounds = (await certificatePanel.boundingBox())!;
    expect(tableBounds.x + tableBounds.width).toBeLessThanOrEqual(certificateBounds.x + certificateBounds.width + 1);
    await expect(certificateTable.getByRole("rowheader", { name: new RegExp(certName) })).toContainText("Renews every 6 months");
    await expect(certificateTable.getByText(/d remaining$/)).toBeVisible();
    await expect(certificateTable.getByRole("button", { name: "View file" })).toBeDisabled();
    await certificatePanel.getByRole("button", { name: "Certificate filters", exact: true }).click();
    const certificateFilters = page.getByRole("dialog", { name: "Certificate filters" });
    await expect(certificateFilters.getByRole("button", { name: /^Validity\b.*All/ })).toBeVisible();
    await certificateFilters.getByRole("button", { name: /^Certificate type\b.*All certificate types/ }).click();
    const searchedTypes = page.waitForResponse((response) => response.ok() && typeSearchRequests.includes(response.url()));
    await page.getByRole("combobox", { name: "Filter options" }).fill(testTypeName);
    await searchedTypes;
    await page.getByRole("option", { name: testTypeName, exact: true }).click();
    await certificateFilters.getByRole("button", { name: "Close certificate filters" }).click();

    await page.getByRole("button", { name: "Add certificate", exact: true }).click();
    await page.getByRole("button", { name: /^Test \/ Certificate type/ }).click();
    await page.getByRole("combobox", { name: "Filter options" }).fill(testTypeName);
    await expect(page.getByRole("option", { name: "All options loaded", exact: true })).toBeVisible();
    await expect(page.getByRole("option", { name: new RegExp(`^${escapeRegExp(testTypeName)}`) })).toBeVisible();
    expect(typeSearchRequests).toHaveLength(1);
    await page.goBack();
    await expect(page.getByRole("heading", { name: assetName, exact: true })).toBeVisible();

    const search = picker.getByRole("searchbox", { name: "Search components" });
    const laterComponent = picker.getByRole("button", { name: new RegExp(`^Component for ${categories[1].name}`) });
    const searchRequest = page.waitForRequest((event) => {
      const url = new URL(event.url());
      return url.pathname.endsWith(componentListPath) && url.searchParams.get("search") === categories[1].name;
    });
    await search.fill(categories[1].name);
    expect(new URL((await searchRequest).url()).searchParams.has("category_id")).toBe(false);
    await expect(laterComponent).toBeVisible();
    expect(componentRequests.some((query) => query.get("category_id") === mappings[1])).toBe(false);
    await search.fill("");
    await expect(laterBranch).toHaveAttribute("aria-expanded", "false");
    await laterBranch.click();
    const laterCategory = picker.getByRole("button", { name: categories[1].name, exact: true });
    await expect(laterCategory).toHaveAttribute("aria-expanded", "false");
    expect(componentRequests.some((query) => query.get("category_id") === mappings[1])).toBe(false);
    const laterLoad = page.waitForRequest((event) => {
      const url = new URL(event.url());
      return url.pathname.endsWith(componentListPath) && url.searchParams.get("category_id") === mappings[1];
    });
    await laterCategory.click();
    await laterLoad;
    await expect(laterComponent).toBeVisible();

    await filterButton.press("Enter");
    const componentFilters = page.getByRole("dialog", { name: "Component filters" });
    const categoryFilter = componentFilters.getByRole("button", { name: /^Category\b.*All categories/i });
    await expect(categoryFilter).toBeVisible();
    await expect(componentFilters.getByText("Component kind", { exact: true })).toHaveCount(0);
    await categoryFilter.click();
    await expect(page.getByRole("option", { name: /^(Z first|M second|A later) category/ })).toHaveText(categoryOrder);
    await page.getByRole("option", { name: categories[2].name, exact: true }).click();
    await componentFilters.getByRole("button", { name: "Close component filters" }).click();
    await expect(picker.getByRole("heading", { level: 3 })).toHaveText([earlier]);
    await expect(picker.getByRole("button", { name: /^(Z first|M second|A later) category/ })).toHaveText([categories[2].name]);
    await expect(page).toHaveURL(new RegExp(`components\\.category_id=${mappings[2]}`));
    await picker.getByRole("button", { name: new RegExp(`^Component for ${categories[2].name}`) }).click();
    await expect(page.getByRole("heading", { name: `Component for ${categories[2].name}` })).toBeVisible();
    await page.getByRole("button", { name: "Edit component", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Edit component", exact: true })).toBeVisible();
    const selectedCategory = page.getByRole("button", { name: new RegExp(`^Category.*${escapeRegExp(categories[2].name)}`) });
    await expect(selectedCategory).toBeVisible();
    expect(categoryPageRequests).toEqual(["1"]);

    let failSecondPage = true;
    await page.route((url) => url.pathname.endsWith(`${scopePath}/categories`) && url.searchParams.get("limit") === "100",
      async (route) => {
        const url = new URL(route.request().url());
        const secondPage = url.searchParams.get("page") === "2";
        if (secondPage && failSecondPage) return route.abort();
        url.searchParams.set("page", "1");
        const response = await route.fetch({ url: url.toString() });
        const payload = await response.json() as { data: { scope_category_id: string }[]; meta: Record<string, number> };
        await route.fulfill({
          response,
          json: {
            data: payload.data.filter((category) => (category.scope_category_id === mappings[2]) === secondPage),
            meta: { ...payload.meta, page: secondPage ? 2 : 1, total_pages: 2 },
          },
        });
      });
    await page.reload();
    await expect(page.getByText("The component form could not load its asset or category references.")).toBeVisible();
    failSecondPage = false;
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(selectedCategory).toBeVisible();
  });

  test("admin can create catalog entries and configure a template", async ({
    page,
  }) => {
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const names = {
      mainCategoryName: `PW Main ${suffix}`,
      categoryName: `PW Category ${suffix}`,
      testName: `PW Test ${suffix}`,
      templateName: `PW Template ${suffix}`,
    };
    const componentName = `PW Component ${suffix}`;
    const alternateScopeName = `PW Alternate Scope ${suffix}`;
    const alternateCategoryName = `PW Alternate Category ${suffix}`;
    const alternateComponentName = `PW Alternate Component ${suffix}`;
    const otherMainName = `PW Other Main ${suffix}`;
    const otherCategoryName = `PW Other Category ${suffix}`;
    const otherComponentName = `PW Other Component ${suffix}`;
    const replacementTypeName = `PW One-Time Replacement ${suffix}`;
    const cleanupRequest = await playwrightRequest.newContext();
    let token = await loginApi(cleanupRequest);
    let failed = false;
    let alternateScopeId: string | undefined;
    const alternateCatalogPaths: string[] = [];

    async function createCatalogEntry(path: string, data: Record<string, string | number | boolean>) {
      const response = await cleanupRequest.post(`${API_BASE_URL}${path}`, {
        headers: { Authorization: `Bearer ${token}` }, data, timeout: 10_000,
      });
      expect(response.status(), `Create ${path}`).toBe(201);
      return response.json();
    }

    try {
      await page.goto("/login");

      await page.getByLabel("Email").fill(ADMIN_EMAIL!);
      await page.getByLabel("Password").fill(ADMIN_PASSWORD!);
      const browserLogin = page.waitForResponse(response => response.url() === `${API_BASE_URL}/login` && response.request().method() === "POST");
      await page.getByRole("button", { name: "Sign in" }).click();
      const loginResponse = await browserLogin;
      expect(loginResponse.status()).toBe(200);
      token = (await loginResponse.json()).token;
      expect(token, "current browser login token for fixture requests").toBeTruthy();

      await expect(page).toHaveURL(/\/dashboard$/);

      await page.getByRole("button", { name: "Configuration", exact: true }).click();
      await page.getByRole("link", { name: "Catalog" }).click();
      await expect(page).toHaveURL(/\/catalog$/);

      await page.getByRole("button", { name: "Create main category", exact: true }).click();
      const mainCategoryDialog = page.getByRole("dialog");
      await mainCategoryDialog.getByLabel("Main category name").fill(names.mainCategoryName);
      await mainCategoryDialog
        .getByLabel("Description")
        .fill("Created by Playwright to verify the catalog flow.");
      await mainCategoryDialog
        .getByRole("button", { name: "Create main category", exact: true })
        .click();

      await expect(page.getByText("Main category created")).toBeVisible();
      await expect(page.getByText(names.mainCategoryName)).toBeVisible();

      await page.getByRole("button", { name: "Create category" }).click();
      const categoryDialog = page.getByRole("dialog");
      await selectCloudscapeOption(page, "catalog-category-main-category", names.mainCategoryName);
      await categoryDialog.getByLabel("Category name").fill(names.categoryName);
      await categoryDialog
        .getByLabel("Description")
        .fill("Created by Playwright to verify the category flow.");
      await categoryDialog.getByRole("button", { name: "Create category" }).click();

      await expect(page.getByText("Category created")).toBeVisible();
      await expect(page.getByText(names.categoryName)).toBeVisible();

      await page.getByRole("button", { name: "Create test / certificate type", exact: true }).click();
      const testDialog = page.getByRole("dialog", { name: "Create test / certificate type", exact: true });
      await testDialog.getByLabel("Test / Certificate type name", { exact: true }).fill(names.testName);
      await testDialog.getByLabel("Validity duration (months)").fill("12");
      await testDialog
        .getByLabel("Description")
        .fill("Created by Playwright to verify the test type flow.");
      await testDialog.getByRole("button", { name: "Create type", exact: true }).click();

      await expect(page.getByText("Test / Certificate type created", { exact: true })).toBeVisible();
      await expect(page.getByText(names.testName)).toBeVisible();

      await page.getByRole("link", { name: "Templates" }).click();
      await expect(page).toHaveURL(/\/templates$/);

      const categoryInput = { category_code: `PW${suffix}`, category_name: `Signer ${suffix}`, active: true };
      const signer = await createCatalogEntry("/competency-category", categoryInput);
      await page.getByRole("button", { name: "Create template" }).click();
      await expect(page).toHaveURL(/\/templates\/new$/);

      await page.getByLabel("Template name").fill(names.templateName);
      await page
        .getByLabel("Description")
        .fill("Created by Playwright to verify the template flow.");
      await page.getByRole("button", { name: "Create template" }).click();

      await expect(page).toHaveURL(/\/templates\/.+\/configure$/);
      await expect(
        page.getByRole("heading", { name: new RegExp(`Configure ${escapeRegExp(names.templateName)}`) })
      ).toBeVisible();

      await page.getByRole("button", { name: "Add component", exact: true }).click();

      const componentDialog = page.getByRole("dialog", { name: "Add template component" });
      await expect(componentDialog).toBeVisible();
      await componentDialog.getByLabel("Component name").fill(componentName);
      await componentDialog
        .locator("textarea")
        .first()
        .fill("Configured by Playwright to verify component setup.");
      await selectCloudscapeOption(
        page,
        "template-component-category",
        `${names.mainCategoryName} > ${names.categoryName}`
      );
      await selectCloudscapeMultiOption(page, "template-component-tests", names.testName);
      await componentDialog.getByText("Select categories", { exact: true }).click();
      await page.getByRole("option", { name: new RegExp(categoryInput.category_name) }).click();
      await page.keyboard.press("Escape");
      await componentDialog.getByRole("button", { name: "Save component" }).click();

      await expect(page.getByText(componentName, { exact: true }).first()).toBeVisible();
      const templateId = page.url().match(/\/templates\/([^/]+)\/configure$/)?.[1];
      expect(templateId).toBeTruthy();
      const configuration = await getTemplateConfiguration(cleanupRequest, token, templateId!);
      const savedComponent = configuration.find((component) => component.name === componentName);
      const signerRequirement = { competency_category_id: signer.competency_category_id, active: true };
      expect(savedComponent?.tests).toMatchObject([{
        test_name: names.testName,
        competency_category_ids: [signer.competency_category_id],
        allowed_competency_categories: [signerRequirement],
      }]);

      await expect(componentDialog).toBeHidden();
      const deactivated = await cleanupRequest.put(`${API_BASE_URL}/competency-category/${signer.competency_category_id}`, {
        headers: { Authorization: `Bearer ${token}` }, data: { ...categoryInput, active: false },
      });
      expect(deactivated.status()).toBe(200);
      await page.reload();
      const secondTab = await page.context().newPage();
      try {
        await secondTab.goto(page.url());
        const edit = (tab: Page) => tab.getByRole("row").filter({ hasText: componentName })
          .getByRole("button", { name: "Edit", exact: true });
        const editor = (tab: Page) => tab.getByRole("dialog", { name: "Edit template component" });
        await edit(page).click();
        await edit(secondTab).click();
        const inactive = categoryInput.category_name + " (Inactive)";
        await expect(editor(page).getByText(inactive, { exact: true })).toBeVisible();
        const winningDescription = "Saved by the first editor";
        await editor(page).getByRole("textbox", { name: "Description" }).fill(winningDescription);
        await editor(page).getByRole("button", { name: "Save component" }).click();
        await expect(editor(page)).toBeHidden();

        await editor(secondTab).getByLabel("Component name").fill("Stale component name");
        await editor(secondTab).getByRole("button", { name: "Save component" }).click();
        await expect(secondTab.getByText("The template changed. Reopen it and try again.")).toBeVisible();
        await expect(editor(secondTab)).toBeHidden();
        await edit(secondTab).click();
        await expect(editor(secondTab).getByRole("textbox", { name: "Description" })).toHaveValue(winningDescription);
        await expect(editor(secondTab).getByText(inactive, { exact: true })).toBeVisible();
        const refreshed = await getTemplateConfiguration(cleanupRequest, token, templateId!);
        expect(refreshed.find((component) => component.name === componentName)?.tests).toMatchObject([{
          test_name: names.testName,
          competency_category_ids: [signer.competency_category_id],
          allowed_competency_categories: [{ ...signerRequirement, active: false }],
        }]);
      } finally {
        await secondTab.close();
      }

      const alternateScope = await createCatalogEntry("/catalog-scope", { scope_name: alternateScopeName });
      alternateScopeId = alternateScope.scope_id;
      const alternateMain = await createCatalogEntry(`/catalog-scope/${alternateScopeId}/main-category`, {
        main_category_name: names.mainCategoryName, sort_order: 1,
      });
      const alternateCategory = await createCatalogEntry(`/catalog-scope/${alternateScopeId}/category`, {
        main_category_id: alternateMain.main_category_id, category_name: alternateCategoryName, sort_order: 1,
      });
      alternateCatalogPaths.push(`/category/${alternateCategory.category_id}`);
      const otherMain = await createCatalogEntry(`/catalog-scope/${alternateScopeId}/main-category`, {
        main_category_name: otherMainName, sort_order: 2,
      });
      alternateCatalogPaths.push(`/main-category/${otherMain.main_category_id}`);
      const otherCategory = await createCatalogEntry(`/catalog-scope/${alternateScopeId}/category`, {
        main_category_id: otherMain.main_category_id, category_name: otherCategoryName, sort_order: 1,
      });
      alternateCatalogPaths.unshift(`/category/${otherCategory.category_id}`);

      // Reload so the editor's scope list includes the fixture created via the API.
      await page.reload();
      await page.getByRole("button", { name: "Add component", exact: true }).click();
      await componentDialog.getByLabel("Component name").fill(alternateComponentName);
      await componentDialog.getByRole("textbox", { name: "Description" }).fill("Keep this description across scopes");
      await selectCloudscapeMultiOption(page, "template-component-tests", names.testName);
      await componentDialog.getByRole("button", { name: /Catalog scope/ }).click();
      await page.getByRole("option", { name: alternateScopeName, exact: true }).click();
      const alternateCategoryLabel = `${names.mainCategoryName} > ${alternateCategoryName}`;
      await selectCloudscapeOption(page, "template-component-category", alternateCategoryLabel);
      await expect(componentDialog.getByRole("textbox", { name: "Component name" })).toHaveValue(alternateComponentName);
      await expect(componentDialog.getByRole("textbox", { name: "Description" })).toHaveValue("Keep this description across scopes");
      await expect(componentDialog.getByRole("group", { name: names.testName, exact: true })).toBeVisible();
      await componentDialog.getByRole("button", { name: "Save component" }).click();
      await expect(componentDialog).toBeHidden();
      await expect(page.getByRole("row").filter({ hasText: alternateComponentName })).toBeVisible();

      await page.getByRole("button", { name: "Add component", exact: true }).click();
      await componentDialog.getByLabel("Component name").fill(otherComponentName);
      const otherCategoryLabel = `${otherMainName} > ${otherCategoryName}`;
      await selectCloudscapeOption(page, "template-component-category", otherCategoryLabel);
      await selectCloudscapeMultiOption(page, "template-component-tests", names.testName);
      await componentDialog.getByRole("button", { name: "Save component" }).click();
      await expect(componentDialog).toBeHidden();

      // A fresh visit starts the editor in the default scope.
      await page.reload();
      const mainCategoryFilter = page.getByRole("button", { name: /^Main category\b/ });
      const categoryFilter = page.getByRole("button", { name: /^Category\b/ });
      const defaultRow = page.getByRole("row").filter({ hasText: componentName });
      const alternateRow = page.getByRole("row").filter({ hasText: alternateComponentName });
      const otherRow = page.getByRole("row").filter({ hasText: otherComponentName });
      await expect(defaultRow).toBeVisible();
      await expect(alternateRow).toBeVisible();
      await expect(otherRow).toBeVisible();
      await categoryFilter.click();
      await page.getByRole("option", { name: alternateCategoryLabel, exact: true }).click();
      await expect(defaultRow).toHaveCount(0);
      await expect(alternateRow).toBeVisible();
      await expect(otherRow).toHaveCount(0);

      await mainCategoryFilter.click();
      await page.getByRole("option", { name: names.mainCategoryName, exact: true }).click();
      await expect(categoryFilter.getByText(alternateCategoryLabel, { exact: true })).toBeVisible();
      await expect(alternateRow).toBeVisible();
      await expect(defaultRow).toHaveCount(0);
      await categoryFilter.click();
      await page.getByRole("option", { name: "All", exact: true }).click();
      await expect(defaultRow).toBeVisible();
      await expect(alternateRow).toBeVisible();
      await expect(otherRow).toHaveCount(0);

      await categoryFilter.click();
      await expect(page.getByRole("option", { name: `${names.mainCategoryName} > ${names.categoryName}`, exact: true })).toBeVisible();
      await expect(page.getByRole("option", { name: otherCategoryLabel, exact: true })).toHaveCount(0);
      await page.getByRole("option", { name: alternateCategoryLabel, exact: true }).click();
      await mainCategoryFilter.click();
      await page.getByRole("option", { name: otherMainName, exact: true }).click();
      await expect(page).not.toHaveURL(/components\.category_id=/);
      await expect(otherRow).toBeVisible();
      await expect(defaultRow).toHaveCount(0);
      await expect(alternateRow).toHaveCount(0);
      await page.getByRole("button", { name: "Clear filters", exact: true }).click();
      await expect(defaultRow).toBeVisible();
      await expect(alternateRow).toBeVisible();
      await expect(otherRow).toBeVisible();

      await page.getByRole("button", { name: "Back to template" }).click();
      await expect(page).toHaveURL(/\/templates\/[^/]+$/);
      await expect(
        page.getByRole("heading", { name: new RegExp(`^${escapeRegExp(names.templateName)}$`) })
      ).toBeVisible();
      await expect(page.getByText(componentName, { exact: true }).first()).toBeVisible();
      await expect(page.getByText(names.testName, { exact: true }).first()).toBeVisible();

      await page.goto("/catalog");
      const testTypeSearch = page.getByRole("searchbox", { name: "Search test and certificate types" });
      await testTypeSearch.fill(names.testName);
      const originalType = page.getByRole("row").filter({ hasText: names.testName });
      await originalType.getByRole("button", { name: "Edit", exact: true }).click();
      const editType = page.getByRole("dialog", { name: "Edit test / certificate type" });
      await expect(editType.getByRole("checkbox", { name: "Requires renewal" })).toBeDisabled();
      await expect(editType.getByText("This type is in use. Create a new type to change whether renewal is required.")).toBeVisible();
      await editType.getByLabel("Description").fill("Description can still be edited");
      await editType.getByRole("button", { name: "Save changes" }).click();
      await expect(editType).toBeHidden();
      await expect(originalType).toContainText("Description can still be edited");

      await page.getByRole("button", { name: "Create test / certificate type", exact: true }).click();
      await testDialog.getByLabel("Test / Certificate type name", { exact: true }).fill(replacementTypeName);
      await testDialog.getByRole("checkbox", { name: "Requires renewal" }).uncheck();
      await testDialog.getByRole("button", { name: "Create type", exact: true }).click();
      await expect(testDialog).toBeHidden();
      await testTypeSearch.fill(replacementTypeName);
      await expect(page.getByRole("row").filter({ hasText: replacementTypeName })).toBeVisible();
      const latestConfiguration = await getTemplateConfiguration(cleanupRequest, token, templateId!);
      expect(latestConfiguration.find((component) => component.name === componentName)?.tests.map((item) => item.test_id))
        .toEqual(savedComponent!.tests.map((item) => item.test_id));
    } catch (failure) {
      failed = true; throw failure;
    } finally {
      try {
        const replacementType = (await getTestTypes(cleanupRequest, token)).find((item) => item.test_name === replacementTypeName);
        if (replacementType) await deleteIfPresent(cleanupRequest, token, "/test-type/" + replacementType.test_id);
        await cleanupByName(cleanupRequest, token, names, alternateScopeId, alternateCatalogPaths);
      }
      catch (failure) {
        await test.info().attach("fixture-cleanup-error", { body: String(failure), contentType: "text/plain" });
        if (!failed) throw failure;
      } finally { await cleanupRequest.dispose(); }
    }
  });
});
