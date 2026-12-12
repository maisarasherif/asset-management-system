import {
  expect,
  request as playwrightRequest,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || "http://127.0.0.1:8080/v1";
const ADMIN_EMAIL = process.env.PLAYWRIGHT_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.PLAYWRIGHT_ADMIN_PASSWORD;

interface CreatedEquipmentType {
  equipment_type_id: string;
}

interface CreatedTestType {
  test_id: string;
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

interface PaginatedResponse<T> {
  data: T[];
}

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

async function postJson<T>(
  request: APIRequestContext,
  token: string,
  path: string,
  data: unknown
) {
  const response = await request.post(`${API_BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    data,
  });

  expect(response.ok()).toBeTruthy();
  return (await response.json()) as T;
}

async function getJson<T>(request: APIRequestContext, token: string, path: string) {
  const response = await request.get(`${API_BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    timeout: 10_000,
  });

  expect(response.ok()).toBeTruthy();
  return (await response.json()) as T;
}

async function deleteIfPresent(request: APIRequestContext, token: string, path: string) {
  const response = await request.delete(`${API_BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    timeout: 10_000,
  });

  expect([200, 404]).toContain(response.status());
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

test.describe("single-asset equipment flow", () => {
  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "Set PLAYWRIGHT_ADMIN_EMAIL and PLAYWRIGHT_ADMIN_PASSWORD to run E2E tests."
  );

  test("admin can create a single-equipment asset and review asset certificates", async ({
    page,
  }) => {
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const equipmentTypeName = `PW Equipment Type ${suffix}`;
    const visualTestName = `PW Single Visual ${suffix}`;
    const loadTestName = `PW Single Load ${suffix}`;
    const assetName = `PW Single Equipment Asset ${suffix}`;
    const setupRequest = await playwrightRequest.newContext();
    let token = await loginApi(setupRequest);
    let failed = false;
    let assetId: string | null = null;
    let equipmentType: CreatedEquipmentType | null = null;
    let visualTest: CreatedTestType | null = null;
    let loadTest: CreatedTestType | null = null;
    let mainCategory: CreatedMainCategory | null = null;
    let category: CreatedCategory | null = null;
    let scopeMainCategory: CreatedScopeMainCategory | null = null;
    let scopeCategory: CreatedScopeCategory | null = null;

    try {
      equipmentType = await postJson<CreatedEquipmentType>(
        setupRequest,
        token,
        "/equipment-type",
        {
          equipment_type_name: equipmentTypeName,
          sort_order: Math.floor(Date.now() / 1000),
          description: "Created by Playwright for single-asset equipment.",
        }
      );

      visualTest = await postJson<CreatedTestType>(setupRequest, token, "/test-type", {
        test_name: visualTestName,
        validity_duration: 12,
        description: "Created by Playwright for single-asset equipment.",
      });

      loadTest = await postJson<CreatedTestType>(setupRequest, token, "/test-type", {
        test_name: loadTestName,
        validity_duration: 6,
        description: "Created by Playwright for single-asset equipment.",
      });

      const sortOrderBase = Math.floor(Date.now() / 1000);
      const mainCategoryName = `PW Single Main ${suffix}`;
      const categoryName = `PW Single Category ${suffix}`;
      mainCategory = await postJson<CreatedMainCategory>(setupRequest, token, "/main-category", {
        main_category_name: mainCategoryName,
        sort_order: sortOrderBase,
        description: "Created by Playwright for single-asset equipment.",
      });
      category = await postJson<CreatedCategory>(setupRequest, token, "/category", {
        main_category_id: mainCategory.main_category_id,
        category_name: categoryName,
        sort_order: sortOrderBase + 1,
        description: "Created by Playwright for single-asset equipment.",
      });

      const defaultScope = await getJson<CatalogScope>(
        setupRequest,
        token,
        "/catalog-scopes/default"
      );
      scopeMainCategory = await postJson<CreatedScopeMainCategory>(
        setupRequest,
        token,
        `/catalog-scope/${defaultScope.scope_id}/main-category`,
        {
          main_category_name: mainCategoryName,
          sort_order: sortOrderBase + 2,
          description: "Created by Playwright for single-asset equipment.",
        }
      );
      scopeCategory = await postJson<CreatedScopeCategory>(
        setupRequest,
        token,
        `/catalog-scope/${defaultScope.scope_id}/category`,
        {
          main_category_id: mainCategory.main_category_id,
          category_name: categoryName,
          sort_order: sortOrderBase + 3,
          description: "Created by Playwright for single-asset equipment.",
        }
      );
      expect(scopeCategory.category_id).toBe(category.category_id);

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

      await page.goto("/equipment-showcase?equipment_type_id=" + equipmentType.equipment_type_id);
      await page.getByRole("button", { name: "Add equipment" }).click();
      await page.getByLabel("Equipment name").fill(assetName);
      await page.getByLabel("Location").fill("PW Single Yard");
      await page
        .getByLabel("Description")
        .fill("Created by Playwright to verify single-asset equipment creation.");

      const dialog = page.getByRole("dialog");
      const serials = dialog.getByRole("textbox", { name: /Serial numbers/ });
      await serials.fill("SER-01, ser-01");
      await expect(dialog.getByText(/Duplicate serial number/)).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Add equipment" })).toBeDisabled();
      await serials.fill("SER-01, SER-02\nSER-03\tSER-04");
      await expect(dialog.getByText("Serial numbers (4)")).toBeVisible();
      await selectCloudscapeMultiOption(page, "single-equipment-test-types", visualTestName);
      await selectCloudscapeMultiOption(page, "single-equipment-test-types", loadTestName);

      await expect(dialog.getByText("Certificate slots: 2")).toBeVisible();
      await dialog.getByRole("button", { name: "Add equipment" }).click();
      await expect(page).toHaveURL(/asset=[0-9a-f-]+/);
      assetId = new URL(page.url()).searchParams.get("asset");
      expect(assetId).toBeTruthy();
      await expect(page.getByText("SER-04", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: assetName })).toBeVisible();
      await expect(page.getByText(equipmentTypeName, { exact: true }).first()).toBeVisible();
      await expect(page.getByRole("heading", { name: /Certificates \(2\)/ })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Components" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Add component" })).toHaveCount(0);
      await expect(page.getByText(visualTestName, { exact: true })).toBeVisible();
      await expect(page.getByText(loadTestName, { exact: true })).toBeVisible();
      await expect(page.getByText("Pending", { exact: true }).first()).toBeVisible();

      const equipment = await getJson<{
        equipment_type_id: string;
        self_component_id: string;
      }>(setupRequest, token, `/asset/${assetId}/single-equipment`);
      expect(equipment.equipment_type_id).toBe(equipmentType.equipment_type_id);

      const components = await getJson<PaginatedResponse<{
        component_id: string;
        component_kind: string;
        category_id: string | null;
      }>>(setupRequest, token, `/components/asset/${assetId}?page=1&limit=20`);
      expect(components.data).toHaveLength(1);
      expect(components.data[0].component_id).toBe(equipment.self_component_id);
      expect(components.data[0].component_kind).toBe("SELF");
      expect(components.data[0].category_id).toBeNull();

      const certificates = await getJson<PaginatedResponse<{
        certificate_name: string;
        status: string;
      }>>(
        setupRequest,
        token,
        `/certificates/component/${equipment.self_component_id}?page=1&limit=20`
      );
      expect(certificates.data.map((certificate) => certificate.certificate_name).sort()).toEqual(
        [loadTestName, visualTestName].sort()
      );
      expect(certificates.data.every((certificate) => certificate.status === "PENDING")).toBe(true);

      const forbiddenComponent = await setupRequest.post(`${API_BASE_URL}/component`, {
        headers: { Authorization: `Bearer ${token}` },
        data: {
          asset_id: assetId,
          category_id: category.category_id,
          scope_category_id: scopeCategory.scope_category_id,
          name: "Forbidden component",
          serial_number: "",
          manufacturer: "",
          description: "",
          location: "",
          assigned_project: "",
          equipment_type: "",
          structure: "",
          model: "",
          class: "",
          class_code: "",
          safety_critical: "NO",
        },
      });
      expect(forbiddenComponent.status()).toBe(409);
    } catch (failure) {
      failed = true; throw failure;
    } finally {
      try {
        if (assetId) {
          await deleteIfPresent(setupRequest, token, `/asset/${assetId}`);
        }
        if (scopeCategory) {
          await deleteIfPresent(
            setupRequest,
            token,
            `/catalog-scope-category/${scopeCategory.scope_category_id}`
          );
        }
        if (category) {
          await deleteIfPresent(setupRequest, token, `/category/${category.category_id}`);
        }
        if (scopeMainCategory) {
          await deleteIfPresent(
            setupRequest,
            token,
            `/catalog-scope-main-category/${scopeMainCategory.scope_main_category_id}`
          );
        }
        if (mainCategory) {
          await deleteIfPresent(setupRequest, token, `/main-category/${mainCategory.main_category_id}`);
        }
        if (equipmentType) {
          await deleteIfPresent(setupRequest, token, `/equipment-type/${equipmentType.equipment_type_id}`);
        }
        if (visualTest) {
          await deleteIfPresent(setupRequest, token, `/test-type/${visualTest.test_id}`);
        }
        if (loadTest) {
          await deleteIfPresent(setupRequest, token, `/test-type/${loadTest.test_id}`);
        }
      } catch (failure) {
        await test.info().attach("fixture-cleanup-error", { body: String(failure), contentType: "text/plain" });
        if (!failed) throw failure;
      } finally { await setupRequest.dispose(); }
    }
  });
});
