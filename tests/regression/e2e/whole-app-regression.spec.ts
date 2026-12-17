import { mkdir, open, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import {
  expect,
  request as playwrightRequest,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

const API_BASE_URL =
  process.env.PLAYWRIGHT_API_BASE_URL || "http://127.0.0.1:8080/v1";
const ADMIN_EMAIL = process.env.PLAYWRIGHT_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.PLAYWRIGHT_ADMIN_PASSWORD;

interface CreatedUser {
  user_id: string;
  email: string;
}

interface CreatedProject {
  project_id: string;
}

interface CreatedAccess {
  access_id: string;
}

interface CreatedMainCategory {
  main_category_id: string;
}

interface CreatedCategory {
  category_id: string;
}

interface CatalogScope {
  scope_id: string;
}

interface CreatedScopeMainCategory {
  scope_main_category_id: string;
}

interface CreatedScopeCategory {
  scope_category_id: string;
  category_id: string;
}

interface CreatedTestType {
  test_id: string;
}

interface CreatedCompetencyCategory {
  competency_category_id: string;
}

interface CreatedTemplate {
  template_id: string;
}

interface CreatedAsset {
  asset_id: string;
}

interface ComponentRecord {
  component_id: string;
}

interface CertificateRecord {
  certificate_id: string;
  certificate_name: string;
}

interface CertificateDetail extends CertificateRecord {
  competency_category_ids: string[];
}

interface PaginatedResponse<T> {
  data: T[];
}

interface RegressionFixture {
  suffix: string;
  clientEmail: string;
  clientPassword: string;
  clientUserId: string;
  projectName: string;
  assetId: string;
  assetName: string;
  warehouseAssetId: string;
  warehouseAssetName: string;
  componentId: string;
  componentName: string;
  certificateId: string;
  certificateName: string;
  templateId: string;
  templateName: string;
  categoryId: string;
  categoryName: string;
  mainCategoryId: string;
  mainCategoryName: string;
  scopeMainCategoryId: string;
  scopeCategoryId: string;
  testId: string;
  testName: string;
  oneTimeTestId: string;
  oneTimeTestName: string;
  competencyCategoryId: string;
  accessId: string;
}

async function loginApi(request: APIRequestContext) {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error(
      "PLAYWRIGHT_ADMIN_EMAIL and PLAYWRIGHT_ADMIN_PASSWORD must be set to run E2E tests.",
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

async function postJson<T>(
  request: APIRequestContext,
  token: string,
  path: string,
  data: unknown,
) {
  const response = await request.post(`${API_BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    data,
  });

  expect(response.ok()).toBeTruthy();
  return (await response.json()) as T;
}

async function putJson(
  request: APIRequestContext,
  token: string,
  path: string,
  data: unknown,
) {
  const response = await request.put(`${API_BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    data,
  });

  expect(response.ok()).toBeTruthy();
}

async function getJson<T>(
  request: APIRequestContext,
  token: string,
  path: string,
) {
  const response = await request.get(`${API_BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  expect(response.ok()).toBeTruthy();
  return (await response.json()) as T;
}

async function deleteIfPresent(
  request: APIRequestContext,
  token: string,
  path: string,
) {
  const response = await request.delete(`${API_BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  expect([200, 404]).toContain(response.status());
}

async function createRegressionFixture(
  request: APIRequestContext,
): Promise<RegressionFixture> {
  const token = await loginApi(request);
  const suffix = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const clientPassword = "WholeAppClient123!";
  const clientEmail = `whole.app.client.${suffix}@example.com`;
  const projectName = `PW Whole Project ${suffix}`;
  const mainCategoryName = `PW Whole Main ${suffix}`;
  const categoryName = `PW Whole Category ${suffix}`;
  const testName = `PW Whole Certificate ${suffix}`;
  const templateName = `PW Whole Template ${suffix}`;
  const componentName = `PW Whole Component ${suffix}`;
  const assetName = `PW Whole Asset ${suffix}`;
  const warehouseAssetName = `PW Warehouse Asset ${suffix}`;
  const sortOrderBase = Math.floor(Date.now() / 1000);

  const clientUser = await postJson<CreatedUser>(request, token, "/user", {
    first_name: "Whole",
    last_name: "Client",
    email: clientEmail,
    password: clientPassword,
    role: "CLIENT",
    status: "ACTIVE",
  });

  const project = await postJson<CreatedProject>(request, token, "/project", {
    project_name: projectName,
    description: "Created by Playwright for whole-app route regression.",
    status: "ACTIVE",
  });

  const access = await postJson<CreatedAccess>(
    request,
    token,
    `/user/${clientUser.user_id}/project-access`,
    {
      project_id: project.project_id,
      status: "ACTIVE",
    },
  );

  const mainCategory = await postJson<CreatedMainCategory>(
    request,
    token,
    "/main-category",
    {
      main_category_name: mainCategoryName,
      description: "Created by Playwright for whole-app route regression.",
      sort_order: sortOrderBase,
    },
  );

  const category = await postJson<CreatedCategory>(
    request,
    token,
    "/category",
    {
      main_category_id: mainCategory.main_category_id,
      category_name: categoryName,
      description: "Created by Playwright for whole-app route regression.",
      sort_order: sortOrderBase + 1,
    },
  );

  const defaultScope = await getJson<CatalogScope>(
    request,
    token,
    "/catalog-scopes/default",
  );

  const scopeMainCategory = await postJson<CreatedScopeMainCategory>(
    request,
    token,
    `/catalog-scope/${defaultScope.scope_id}/main-category`,
    {
      main_category_name: mainCategoryName,
      description: "Created by Playwright for whole-app route regression.",
      sort_order: sortOrderBase + 2,
    },
  );

  const scopeCategory = await postJson<CreatedScopeCategory>(
    request,
    token,
    `/catalog-scope/${defaultScope.scope_id}/category`,
    {
      main_category_id: mainCategory.main_category_id,
      category_name: categoryName,
      description: "Created by Playwright for whole-app route regression.",
      sort_order: sortOrderBase + 3,
    },
  );
  expect(scopeCategory.category_id).toBe(category.category_id);

  const testType = await postJson<CreatedTestType>(
    request,
    token,
    "/test-type",
    {
      test_name: testName,
      validity_duration: 12,
      description: "Created by Playwright for whole-app route regression.",
    },
  );
  const oneTimeTestName = `PW Manufacturer Certificate ${suffix}`;
  const oneTimeTestType = await postJson<CreatedTestType>(
    request,
    token,
    "/test-type",
    {
      test_name: oneTimeTestName,
      requires_renewal: false,
      description: "Created by Playwright to verify one-time certificate types.",
    },
  );

  const competencyCategory = await postJson<CreatedCompetencyCategory>(
    request,
    token,
    "/competency-category",
    {
      category_code: `PW-WHOLE-CERT-${suffix}`,
      category_name: `PW Whole Certifier ${suffix}`,
      description: "Created by Playwright to verify limited certificate competent-person categories.",
      active: true,
    },
  );

  const template = await postJson<CreatedTemplate>(
    request,
    token,
    "/template",
    {
      template_name: templateName,
      description: "Created by Playwright for whole-app route regression.",
    },
  );

  await putJson(
    request,
    token,
    `/template/${template.template_id}/configuration`,
    {
      components: [
        {
          category_id: category.category_id,
          scope_category_id: scopeCategory.scope_category_id,
          name: componentName,
          description: "Generated by whole-app route regression.",
          serial_number: `PW-WHOLE-${suffix}`,
          manufacturer: "Playwright",
          location: "Whole App Yard",
          assigned_project_id: project.project_id,
          equipment_type: "Route Harness",
          structure: "Portable",
          model: "PW-1",
          class: "A",
          class_code: "A1",
          safety_critical: "YES",
          tests: [
            {
              test_id: testType.test_id,
              competency_category_ids: [
                competencyCategory.competency_category_id,
              ],
            },
          ],
        },
      ],
    },
  );

  const asset = await postJson<CreatedAsset>(request, token, "/asset", {
    name: assetName,
    photo: "https://example.com/whole-app-asset.png",
    datasheet: "https://example.com/whole-app-datasheet.pdf",
    description: "Created by Playwright to verify all Cloudscape routes.",
    status: "ACTIVE",
    asset_kind: "COMPONENTIZED",
    location: "Whole App Yard",
    assigned_project_id: project.project_id,

    template_id: template.template_id,
  });

  const warehouseAsset = await postJson<CreatedAsset>(request, token, "/asset", {
    name: warehouseAssetName,
    photo: "",
    datasheet: "",
    description: "Created by Playwright to verify warehouse asset state.",
    status: "ACTIVE",
    asset_kind: "COMPONENTIZED",
    location: "Warehouse A",
    assigned_project: "",

    template_id: null,
  });

  const components = await getJson<PaginatedResponse<ComponentRecord>>(
    request,
    token,
    `/components/asset/${asset.asset_id}?page=1&limit=20`,
  );
  expect(components.data).toHaveLength(1);
  const componentId = components.data[0].component_id;

  const certificates = await getJson<PaginatedResponse<CertificateRecord>>(
    request,
    token,
    `/certificates/component/${componentId}?page=1&limit=20`,
  );
  expect(certificates.data).toHaveLength(1);
  const certificate = certificates.data[0];
  const certificateDetail = await getJson<CertificateDetail>(
    request,
    token,
    `/certificate/${certificate.certificate_id}`,
  );
  expect(certificateDetail.competency_category_ids).toContain(
    competencyCategory.competency_category_id,
  );

  return {
    suffix,
    clientEmail,
    clientPassword,
    clientUserId: clientUser.user_id,
    projectName,
    assetId: asset.asset_id,
    assetName,
    warehouseAssetId: warehouseAsset.asset_id,
    warehouseAssetName,
    componentId,
    componentName,
    certificateId: certificate.certificate_id,
    certificateName: certificate.certificate_name,
    templateId: template.template_id,
    templateName,
    categoryId: category.category_id,
    categoryName,
    mainCategoryId: mainCategory.main_category_id,
    mainCategoryName,
    scopeMainCategoryId: scopeMainCategory.scope_main_category_id,
    scopeCategoryId: scopeCategory.scope_category_id,
    testId: testType.test_id,
    testName,
    oneTimeTestId: oneTimeTestType.test_id,
    oneTimeTestName,
    competencyCategoryId: competencyCategory.competency_category_id,
    accessId: access.access_id,
  };
}

async function cleanupRegressionFixture(
  request: APIRequestContext,
  fixture: RegressionFixture | null,
) {
  if (!fixture) {
    return;
  }

  const token = await loginApi(request);

  await deleteIfPresent(request, token, `/asset/${fixture.warehouseAssetId}`);
  await deleteIfPresent(request, token, `/asset/${fixture.assetId}`);
  await deleteIfPresent(request, token, `/template/${fixture.templateId}`);
  await deleteIfPresent(
    request,
    token,
    `/catalog-scope-category/${fixture.scopeCategoryId}`,
  );
  await deleteIfPresent(request, token, `/category/${fixture.categoryId}`);
  await deleteIfPresent(
    request,
    token,
    `/catalog-scope-main-category/${fixture.scopeMainCategoryId}`,
  );
  await deleteIfPresent(
    request,
    token,
    `/main-category/${fixture.mainCategoryId}`,
  );
  await deleteIfPresent(request, token, `/test-type/${fixture.testId}`);
  await deleteIfPresent(request, token, `/test-type/${fixture.oneTimeTestId}`);
  await deleteIfPresent(
    request,
    token,
    `/user-project-access/${fixture.accessId}`,
  );
  await deleteIfPresent(request, token, `/user/${fixture.clientUserId}`);
}

async function loginStaff(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL!);
  await page.getByLabel("Password").fill(ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

async function loginClient(page: Page, fixture: RegressionFixture) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Client" }).click();
  await page.getByLabel("Email").fill(fixture.clientEmail);
  await page.getByLabel("Password").fill(fixture.clientPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/client\/assets$/);
}

async function expectHealthyPage(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator(".route-error-page")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Page error" })).toHaveCount(
    0,
  );
}

async function expectVisibleText(page: Page, text: string | RegExp) {
  const matches = page.getByText(text);
  await expect(matches.first()).toBeAttached();
  await expect
    .poll(async () => {
      const count = await matches.count();
      for (let index = 0; index < count; index += 1) {
        if (await matches.nth(index).isVisible()) {
          return true;
        }
      }
      return false;
    })
    .toBe(true);
}

async function expectRoute(
  page: Page,
  path: string,
  visibleTexts: Array<string | RegExp>,
) {
  await expectHealthyPage(page, path);
  for (const visibleText of visibleTexts) {
    await expectVisibleText(page, visibleText);
  }
}

async function expectOversizeCertificateUploadGuard(
  page: Page,
  options: { expectFileNameCleared?: boolean; renewal?: boolean } = {},
) {
  const fileName = "oversized-certificate.pdf";
  if (options.renewal) {
    await page.getByRole("button", { name: "Upload external document", exact: true }).click();
  }
  const fileInput = options.renewal ? page.getByLabel("Certificate renewal file", { exact: true }) : page.locator('input[type="file"]');
  // A path keeps the 10 MB fixture out of Playwright's DevTools/trace payload.
  const filePath = test.info().outputPath(fileName);
  await mkdir(dirname(filePath), { recursive: true });
  const file = await open(filePath, "w");
  try {
    await file.truncate(10 * 1024 * 1024 + 1);
  } finally {
    await file.close();
  }
  try {
    await fileInput.setInputFiles(filePath);
    await expectVisibleText(page, "Certificate file must be 10 MB or smaller.");
    if (options.expectFileNameCleared) {
      await expect(page.getByText(fileName)).toHaveCount(0);
    }
  } finally {
    await unlink(filePath);
  }
}

test.describe("whole app regression", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "Set PLAYWRIGHT_ADMIN_EMAIL and PLAYWRIGHT_ADMIN_PASSWORD to run E2E tests.",
  );

  test("admin can open every major routed screen against current app data", async ({
    page,
  }) => {
    const setupRequest = await playwrightRequest.newContext();
    let fixture: RegressionFixture | null = null;

    try {
      fixture = await createRegressionFixture(setupRequest);
      await loginStaff(page);

      await expectRoute(page, `/assets/${fixture.assetId}`, [
        fixture.assetName,
        "Components",
        "Certificates",
      ]);

      await expectRoute(page, "/dashboard", [
        "Asset dashboard",
        fixture.assetName,
        "Certificate status",
        "Operating hours",
        "Work Orders",
        "Certificate action queue",
      ]);
      await expectRoute(page, "/assets", [
        "Diving Systems",
        fixture.assetName,
      ]);
      await expectRoute(page, "/equipment-showcase", ["Equipment Showcase", "View unclassified equipment", /Type overview|No equipment types available/]);
      await expectRoute(page, "/assets/new", [
        "Create diving system",
        "Asset information",
        "No project - warehouse",
      ]);
      await page.goto("/assets");
      const systemCard = page.locator(".asset-directory-card").filter({
        has: page.getByRole("link", { name: fixture.assetName, exact: true }),
      });
      const expectSystemEdit = async () => {
        await expect(page).toHaveURL(new RegExp(`/assets/${fixture.assetId}/edit$`));
        await expect(page.getByRole("heading", { name: "Edit system", exact: true })).toBeVisible();
        await expect(page.getByRole("heading", { name: "Asset information" })).toBeVisible();
        await expect(page.getByRole("heading", { name: /Workspace impact|Template preview/ })).toHaveCount(0);
      };
      const systemSearch = page.getByPlaceholder("Search diving systems");
      await systemSearch.fill(fixture.assetName);
      await expect(systemCard.getByRole("link", { name: /View datasheet/ })).toHaveAttribute(
        "href", "https://example.com/whole-app-datasheet.pdf",
      );
      await expect(systemCard.getByText(/^(Components|Certificates|Expiring \/ expired|Next service at)$/)).toHaveCount(0);
      const listUrl = page.url();
      const editFromList = systemCard.getByRole("button", { name: "Edit system", exact: true });
      const listEditor = page.getByRole("dialog", { name: "Edit system", exact: true });

      await editFromList.click();
      await listEditor.getByRole("textbox", { name: "Class", exact: true }).fill("Discard this edit");
      await listEditor.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(listEditor).toBeHidden();
      await expect(page).toHaveURL(listUrl);
      await expect(systemSearch).toHaveValue(fixture.assetName);

      await editFromList.click();
      await expect(listEditor.getByRole("textbox", { name: "Class", exact: true })).toHaveValue("");
      await listEditor.getByRole("textbox", { name: "System serial number" }).fill("DS-" + fixture.assetId);
      await listEditor.getByRole("textbox", { name: "Manufacturer", exact: true }).fill("Marine Systems");
      await listEditor.getByRole("textbox", { name: "Model", exact: true }).fill("DS 400");
      await listEditor.getByRole("textbox", { name: "Class", exact: true }).fill("Lloyd's Register");
      await listEditor.getByRole("button", { name: "Save changes", exact: true }).click();
      await expect(listEditor).toBeHidden();
      await expect(page).toHaveURL(listUrl);
      await expect(systemSearch).toHaveValue(fixture.assetName);
      for (const value of ["DS-" + fixture.assetId, "Marine Systems", "DS 400", "Lloyd's Register"]) {
        await expect(systemCard.getByText(value, { exact: true })).toBeVisible();
      }

      await page.goto(`/assets/${fixture.assetId}`);
      await page.getByRole("button", { name: "Back to asset", exact: true }).click();
      await expect(page).toHaveURL((url) => url.pathname === "/assets" && url.searchParams.get("asset_id") === fixture!.assetId);
      await expect(page.getByRole("heading", { name: "Diving system details" })).toBeVisible();
      await expect(editFromList).toBeVisible();

      // The existing edit route remains available independently of the component workspace.
      await page.goto(`/assets/${fixture.assetId}/edit`);
      await expectSystemEdit();
      await expect(page.getByRole("textbox", { name: "System serial number" })).toHaveValue("DS-" + fixture.assetId);
      await expect(page.getByRole("textbox", { name: "Manufacturer", exact: true })).toHaveValue("Marine Systems");
      await expect(page.getByRole("textbox", { name: "Model", exact: true })).toHaveValue("DS 400");
      await expect(page.getByRole("textbox", { name: "Class", exact: true })).toHaveValue("Lloyd's Register");
      await expectRoute(page, `/assets/${fixture.warehouseAssetId}/edit`, [
        "Edit asset",
        "Asset information",
        "No project - warehouse",
      ]);
      await expectRoute(
        page,
        `/work-orders?asset_id=${fixture.assetId}`,
        ["Work Orders"],
      );
      await expectRoute(page, `/assets/${fixture.assetId}/components/new`, [
        "Create component",
        "Component information",
      ]);
      await expectRoute(
        page,
        `/assets/${fixture.assetId}/components/${fixture.componentId}/edit`,
        ["Edit component", "Component information"],
      );
      await expectRoute(
        page,
        `/assets/${fixture.assetId}/components/${fixture.componentId}/certificates/new`,
        ["Create certificate", "Certificate information"],
      );
      await expectOversizeCertificateUploadGuard(page);
      await expectRoute(
        page,
        `/assets/${fixture.assetId}/components/${fixture.componentId}/certificates/${fixture.certificateId}`,
        [fixture.certificateName, "Certificate summary"],
      );
      await expectOversizeCertificateUploadGuard(page, {
        expectFileNameCleared: true,
        renewal: true,
      });
      await expectRoute(
        page,
        `/assets/${fixture.assetId}/components/${fixture.componentId}/certificates/${fixture.certificateId}/edit`,
        ["Edit certificate", "Certificate information"],
      );

      await expectRoute(page, "/templates", [
        "Templates",
        fixture.templateName,
      ]);
      await expectRoute(page, "/templates/new", [
        "Create template",
        "Template details",
      ]);
      await expectRoute(page, `/templates/${fixture.templateId}`, [
        fixture.templateName,
        "Configuration status",
      ]);
      await expectRoute(page, `/templates/${fixture.templateId}/configure`, [
        new RegExp(`Configure ${fixture.templateName}`),
        "Template components",
      ]);

      await expectRoute(page, "/catalog", [
        "Catalog",
        "Test / Certificate types",
        fixture.mainCategoryName,
        fixture.categoryName,
        fixture.testName,
        fixture.oneTimeTestName,
        "No renewal",
      ]);
      await expectRoute(page, "/administration", ["Administration", "Users"]);
      await expectRoute(page, "/client-access", [
        "Client access",
        fixture.projectName,
      ]);
      await expectRoute(page, "/scheduler", [
        "Scheduler management",
        "Run scheduler now",
        "Job audit",
      ]);
      await expectRoute(page, "/account", ["Account", ADMIN_EMAIL!]);
    } finally {
      await cleanupRegressionFixture(setupRequest, fixture);
      await setupRequest.dispose();
    }
  });

  test("client role is confined to the client portal and account routes", async ({
    page,
  }) => {
    const setupRequest = await playwrightRequest.newContext();
    let fixture: RegressionFixture | null = null;

    try {
      fixture = await createRegressionFixture(setupRequest);
      await loginClient(page, fixture);

      await expectRoute(page, "/client/assets", [
        "Client asset portal",
        fixture.assetName,
      ]);
      await expectRoute(page, `/client/assets/${fixture.assetId}`, [
        fixture.assetName,
        "Components",
        "Certificates",
      ]);
      await expectRoute(page, "/account", ["Account", fixture.clientEmail]);

      await page.goto("/equipment-showcase");
      await expect(page).toHaveURL(/\/client\/assets$/);
      await expect(page.getByRole("link", { name: "Equipment Showcase", exact: true })).toHaveCount(0);

      await page.goto("/templates");
      await expect(page).toHaveURL(/\/client\/assets$/);
      await expect(
        page.getByText(fixture.assetName, { exact: true }).first(),
      ).toBeVisible();
    } finally {
      await cleanupRegressionFixture(setupRequest, fixture);
      await setupRequest.dispose();
    }
  });
});
