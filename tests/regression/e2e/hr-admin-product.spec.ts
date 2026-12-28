import { addMonths } from "../../../ams-frontend-cloudscape/src/utils/addMonths";
import {
  expect,
  request as playwrightRequest,
  test,
  type APIRequestContext,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const API_BASE_URL = process.env.PLAYWRIGHT_API_BASE_URL || "http://127.0.0.1:8080/v1";
const ADMIN_EMAIL = process.env.PLAYWRIGHT_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.PLAYWRIGHT_ADMIN_PASSWORD;

type ProductRole = "ADMIN" | "USER" | "VIEWER";
type SubjectType = "PERSON" | "VEHICLE" | "COMPANY";

interface CreatedUser {
  user_id: string;
  email: string;
}

interface CreatedRecordType {
  record_type_id: string;
  type_name: string;
}

interface NotificationConfiguration {
  product_key: "HR_ADMIN";
  email_recipients: string;
  clickup_list_id: string;
  clickup_assignee_ids: string;
  default_reminder_days: number[];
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

async function getJson<T>(request: APIRequestContext, path: string, token?: string) {
  const response = await request.get(`${API_BASE_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  await expect(response, `GET ${path}`).toBeOK();
  return (await response.json()) as T;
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

  if (!response.ok()) {
    throw new Error(`POST ${path} failed with ${response.status()}: ${await response.text()}`);
  }
  return (await response.json()) as T;
}

async function putJson<T>(
  request: APIRequestContext,
  token: string,
  path: string,
  data: unknown
) {
  const response = await request.put(`${API_BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    data,
  });

  if (!response.ok()) {
    throw new Error(`PUT ${path} failed with ${response.status()}: ${await response.text()}`);
  }
  return (await response.json()) as T;
}

async function deleteIfPresent(request: APIRequestContext, token: string, path: string) {
  const response = await request.delete(`${API_BASE_URL}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  expect([200, 404]).toContain(response.status());
}

async function createHRAdminUser(
  request: APIRequestContext,
  token: string,
  suffix: string,
  productRole: ProductRole
) {
  const password = `HrAdmin-${productRole}-${suffix}!`;
  const user = await postJson<CreatedUser>(request, token, "/hr-admin/users", {
    first_name: "HR",
    last_name: productRole,
    email: `pw-hr-admin-${productRole.toLowerCase()}-${suffix}@example.com`,
    password,
    role: productRole,
    status: "ACTIVE",
  });

  return { ...user, password, productRole };
}

async function createRecordType(
  request: APIRequestContext,
  token: string,
  subjectType: SubjectType,
  typeName: string,
  renewalBehavior: "RENEWABLE" | "ONE_TIME"
) {
  return postJson<CreatedRecordType>(request, token, "/hr-admin/compliance-record-types", {
    subject_type: subjectType,
    type_name: typeName,
    renewal_behavior: renewalBehavior,
    default_validity_months: renewalBehavior === "RENEWABLE" ? 12 : null,
    reminder_policy_days: renewalBehavior === "RENEWABLE" ? [45, 15, 5] : [],
    requires_document: false,
    active: true,
    description: "Created by HR/Admin browser regression",
  });
}

async function restoreNotificationConfiguration(
  request: APIRequestContext,
  token: string,
  config: NotificationConfiguration | null
) {
  if (!config) {
    return;
  }

  await putJson(request, token, "/hr-admin/notification-configuration", {
    email_recipients: config.email_recipients || "",
    clickup_list_id: config.clickup_list_id || "",
    clickup_assignee_ids: config.clickup_assignee_ids || "",
  });
  await putJson(request, token, "/hr-admin/reminder-policy", {
    default_reminder_days: config.default_reminder_days?.length
      ? config.default_reminder_days
      : [30, 7, 1],
  });
}

async function loginStaff(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/(dashboard|hr-admin)$/);
}

async function downloadMatrix(
  page: Page,
  testInfo: TestInfo,
  label: string,
  included: string[],
  excluded: string[],
  formats: ("PDF" | "Excel")[] = ["PDF", "Excel"],
  reference?: Date,
) {
  const generationDate = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dubai", year: "numeric", month: "short", day: "2-digit",
  });
  for (const format of formats) {
    const extension = format === "PDF" ? "pdf" : "xlsx";
    const expectedFilename = `PMS Training and Compliance Matrix.${extension}`;
    const before = generationDate.format(reference ?? new Date());
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: `Download ${format}` }).click(),
    ]);
    const after = generationDate.format(reference ?? new Date());
    expect(download.suggestedFilename()).toBe(expectedFilename);
    const path = testInfo.outputPath(`${label}.${extension}`);
    await download.saveAs(path);
    await testInfo.attach(`${label}.${extension}`, { path });
    const content = execFileSync("python3", [
      resolve(__dirname, "../support/inspect-training-matrix.py"),
      path,
    ], { encoding: "utf8" });
    expect(content).toContain("PMS Training and Compliance Matrix");
    expect([before, after].some((date) => content.includes(`Generated on ${date}`))).toBe(true);
    for (const value of included) expect(content).toContain(value);
    for (const value of excluded) expect(content).not.toContain(value);
  }
}

function matrixLayout(path: string) {
  return execFileSync("python3", [resolve(__dirname, "../support/inspect-training-matrix.py"), path, "--layout"], {
    encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
  });
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isoDateOffset(days: number, reference: Date) {
  // Renewal queue SQL compares calendar dates in Asia/Dubai, including when
  // Dubai has entered tomorrow but the UTC date has not changed yet.
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Dubai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(reference);
  const part = (type: "year" | "month" | "day") =>
    Number(parts.find((value) => value.type === type)!.value);
  const date = new Date(Date.UTC(part("year"), part("month") - 1, part("day") + days));
  return date.toISOString();
}

async function chooseSelectOption(page: Page, label: string, optionName: string | RegExp) {
  const labelPattern =
    label === "Subject"
      ? /^Subject(?! type)/
      : new RegExp(`^${escapeRegExp(label)}(\\s|$)`);
  const dialog = page.getByRole("dialog");
  const scope = await dialog.count() ? dialog : page;
  await scope.getByRole("button", { name: labelPattern }).first().click();
  if (typeof optionName === "string" && (label === "Subject" || label === "Record type")) {
    await scope.getByRole("combobox", { name: "Filter options" }).fill(optionName);
  }
  await page.getByRole("option", { name: optionName }).click();
}

async function openRowActions(page: Page, rowText: string | RegExp) {
  const row = page.getByRole("row").filter({ hasText: rowText }).first();
  await row.getByRole("button", { name: "Actions" }).click();
}

async function createPersonThroughUi(page: Page, suffix: string) {
  await page.goto("/hr-admin/persons");
  await expect(page.getByRole("heading", { name: "Persons", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Create person" }).first().click();
  const createDialog = page.getByRole("dialog", { name: "Create person" });
  await expect(createDialog).toBeVisible();
  await createDialog.getByLabel("Person code").fill(`PW-HRP-${suffix}`);
  await createDialog.getByLabel("Full name").fill(`PW HR Person ${suffix}`);
  await chooseSelectOption(page, "Department", "HR & Administration");
  await createDialog.getByLabel("Role title").fill("Coordinator");
  await createDialog.getByRole("button", { name: "Create person" }).click();
  await expect(page.getByText("Person created")).toBeVisible();
  await expect(page.getByText(`PW HR Person ${suffix}`)).toBeVisible();

  await openRowActions(page, `PW HR Person ${suffix}`);
  await page.getByText("Edit", { exact: true }).click();
  const editDialog = page.getByRole("dialog", { name: "Edit person" });
  await expect(editDialog).toBeVisible();
  await editDialog.getByLabel("Role title").fill("Compliance Coordinator");
  await editDialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Person updated")).toBeVisible();
  await expect(page.getByText("Compliance Coordinator")).toBeVisible();
}

async function createVehicleThroughUi(page: Page, suffix: string) {
  await page.goto("/hr-admin/vehicles");
  await expect(page.getByRole("heading", { name: "Vehicles", exact: true })).toBeVisible();
  await expect(page.getByText("separate from AMS assets")).toBeVisible();
  await page.getByRole("button", { name: "Create vehicle" }).first().click();
  const createDialog = page.getByRole("dialog", { name: "Create vehicle" });
  await expect(createDialog).toBeVisible();
  await createDialog.getByLabel("Plate number").fill(`PW-VEH-${suffix}`);
  await createDialog.getByLabel("Make").fill("Toyota");
  await createDialog.getByLabel("Model").fill("Hiace");
  await createDialog.getByLabel("Year").fill("2024");
  await createDialog.getByRole("button", { name: "Create vehicle" }).click();
  await expect(page.getByText("Vehicle created")).toBeVisible();
  await expect(page.getByText(`PW-VEH-${suffix}`)).toBeVisible();

  await openRowActions(page, `PW-VEH-${suffix}`);
  await page.getByText("Edit", { exact: true }).click();
  const editDialog = page.getByRole("dialog", { name: "Edit vehicle" });
  await expect(editDialog).toBeVisible();
  await editDialog.getByLabel("Model").fill("Hiace GL");
  await editDialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Vehicle updated")).toBeVisible();
  await expect(page.getByText("Hiace GL")).toBeVisible();
}

async function createCompanyThroughUi(page: Page, suffix: string) {
  const companyName = `PW HR Company ${suffix}`;

  await page.goto("/hr-admin/companies");
  await expect(page.getByRole("heading", { name: "Companies", exact: true })).toBeVisible();
  await expect(page.getByText("company responsibility subjects")).toBeVisible();
  await page.getByRole("button", { name: "Create company" }).first().click();
  const createDialog = page.getByRole("dialog", { name: "Create company" });
  await expect(createDialog).toBeVisible();
  await createDialog.getByLabel("Company code").fill(`PW-HRC-${suffix}`);
  await createDialog.getByLabel("Company name").fill(companyName);
  await createDialog.getByLabel("Location").fill("Dubai");
  await createDialog.getByRole("button", { name: "Create company" }).click();
  await expect(page.getByText("Company created")).toBeVisible();
  await expect(page.getByText(companyName)).toBeVisible();

  await openRowActions(page, companyName);
  await page.getByText("Edit", { exact: true }).click();
  const editDialog = page.getByRole("dialog", { name: "Edit company" });
  await expect(editDialog).toBeVisible();
  await editDialog.getByLabel("Location").fill("Dubai HQ");
  await editDialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Company updated")).toBeVisible();
  await expect(page.getByText("Dubai HQ")).toBeVisible();

  return companyName;
}

async function createRecordTypeThroughUi(page: Page, suffix: string) {
  const typeName = `PW Visa ${suffix}`;

  await page.goto("/hr-admin/record-types");
  await expect(page.getByRole("heading", { name: "Record Types", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Create record type" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Create record type" });
  await expect(dialog).toBeVisible();
  await chooseSelectOption(page, "Subject type", "Person");
  await dialog.getByLabel("Type name").fill(typeName);
  await chooseSelectOption(page, "Renewal behavior", "Renewable");
  await dialog.getByLabel("Default validity months").fill("24");
  await dialog.getByLabel("Reminder days").fill("90, 30, 7");
  await dialog.getByLabel("Requires document").uncheck();
  await dialog.getByLabel("Description").fill("Browser regression renewable person record");
  await dialog.getByRole("button", { name: "Create record type" }).click();
  await expect(page.getByText("Record type created")).toBeVisible();
  await expect(page.getByText(typeName)).toBeVisible();

  return typeName;
}

async function createRecordThroughUi(
  page: Page,
  subjectType: SubjectType,
  subjectName: string,
  recordTypeName: string,
  issueDate: string,
  expiryDate: string,
  authority: string,
  documentNumber?: string,
) {
  await page.goto("/hr-admin/records");
  await expect(page.getByRole("heading", { name: "Records", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Create record" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Create compliance record" });
  await expect(dialog).toBeVisible();
  await chooseSelectOption(page, "Subject type", subjectType === "PERSON" ? "Person" : subjectType === "VEHICLE" ? "Vehicle" : "Company");
  await chooseSelectOption(page, "Subject", subjectName);
  await chooseSelectOption(page, "Record type", recordTypeName);
  if (recordTypeName.startsWith("PW Visa ")) {
    await dialog.getByRole("textbox", { name: "Issue date" }).fill("29/02/2024");
    await expect(dialog.getByRole("textbox", { name: "Expiry date" })).toHaveValue("28/02/2026");
  }
  await dialog.getByRole("textbox", { name: "Issue date" }).fill(issueDate);
  if (expiryDate) {
    await expect(dialog.getByRole("textbox", { name: "Expiry date" })).toHaveValue(expiryDate);
  }
  if (documentNumber !== undefined) {
    await dialog.getByRole("textbox", { name: "Document number", exact: true }).fill(documentNumber);
  }
  await dialog.getByLabel("Issuing authority").fill(authority);
  await dialog.getByLabel("Notes").fill(`Created for ${subjectName}`);
  await dialog.getByRole("button", { name: "Create record" }).click();
  await expect(page.getByText("Compliance record created")).toBeVisible();
  const createdRow = page.getByRole("row")
    .filter({ has: page.getByText(recordTypeName, { exact: true }) })
    .filter({ hasText: subjectName });
  await expect(createdRow).toBeVisible();
}

test.describe("HR/Admin product E2E", () => {
  test("in-use record types keep their renewal behavior", async ({ page }) => {
    const api = await playwrightRequest.newContext();
    try {
      const token = await loginApi(api);
      const suffix = String(Date.now());
      const person = await postJson<{ person_id: string }>(api, token, "/hr-admin/persons", {
        person_code: "H5-" + suffix, full_name: "H5 Person " + suffix, department: "HR & Administration",
      });
      const original = await createRecordType(api, token, "PERSON", "One-time training " + suffix, "ONE_TIME");
      await postJson(api, token, "/hr-admin/compliance-records", {
        subject_type: "PERSON", subject_id: person.person_id, record_type_id: original.record_type_id,
      });
      await loginStaff(page, ADMIN_EMAIL!, ADMIN_PASSWORD!);
      await page.goto("/hr-admin/record-types");
      const search = page.getByRole("searchbox", { name: "Search record types" });
      await search.fill(original.type_name);
      const originalRow = page.getByRole("row").filter({ hasText: original.type_name });
      await originalRow.getByRole("button", { name: "Edit", exact: true }).click();
      const edit = page.getByRole("dialog", { name: "Edit record type" });
      await expect(edit.getByRole("button", { name: /^Renewal behavior/ })).toBeDisabled();
      await expect(edit.getByText("This record type is in use. Create a new type to change its renewal behavior.")).toBeVisible();
      await edit.getByLabel("Description").fill("Updated while keeping the original rule");
      await edit.getByRole("button", { name: "Save changes" }).click();
      await expect(edit).toBeHidden();
      await originalRow.getByRole("button", { name: "Edit", exact: true }).click();
      await expect(edit.getByLabel("Description")).toHaveValue("Updated while keeping the original rule");
      await edit.getByRole("button", { name: "Cancel", exact: true }).click();

      await page.getByRole("button", { name: "Create record type", exact: true }).click();
      const create = page.getByRole("dialog", { name: "Create record type" });
      const replacementName = "Renewable training " + suffix;
      await create.getByLabel("Type name").fill(replacementName);
      await chooseSelectOption(page, "Renewal behavior", "Renewable");
      await create.getByLabel("Default validity months").fill("12");
      await create.getByRole("button", { name: "Create record type" }).click();
      await expect(create).toBeHidden();
      await search.fill(replacementName);
      await expect(page.getByRole("row").filter({ hasText: replacementName })).toContainText("Renewable");

      const originalRecords = await getJson<{ data: { record_type_id: string; expiry_status: string }[] }>(
        page.request, "/hr-admin/compliance-records?record_type_id=" + original.record_type_id);
      expect(originalRecords.data).toHaveLength(1);
      expect(originalRecords.data[0]).toMatchObject({ record_type_id: original.record_type_id, expiry_status: "NO_EXPIRY" });
    } finally {
      await api.dispose();
    }
  });

  test("in-use record types keep their subject and stay in the training matrix", async ({ page }) => {
    const api = await playwrightRequest.newContext();
    try {
      const token = await loginApi(api);
      const suffix = String(Date.now());
      const personName = `H1 Person ${suffix}`;
      const documentNumber = `H1-${suffix}`;
      const person = await postJson<{ person_id: string }>(api, token, "/hr-admin/persons", {
        person_code: documentNumber, full_name: personName, department: "HR & Administration",
      });
      const original = await createRecordType(api, token, "PERSON", `Person training ${suffix}`, "ONE_TIME");
      await postJson(api, token, "/hr-admin/compliance-records", {
        subject_type: "PERSON", subject_id: person.person_id, record_type_id: original.record_type_id,
        document_number: documentNumber,
      });

      await loginStaff(page, ADMIN_EMAIL!, ADMIN_PASSWORD!);
      await page.goto("/hr-admin/record-types");
      const search = page.getByRole("searchbox", { name: "Search record types" });
      await search.fill(original.type_name);
      await page.getByRole("row").filter({ hasText: original.type_name })
        .getByRole("button", { name: "Edit", exact: true }).click();
      const edit = page.getByRole("dialog", { name: "Edit record type" });
      await expect(edit.getByRole("button", { name: /^Subject type/ })).toBeDisabled();
      await expect(edit.getByText("This record type is in use. Create a new type to change its subject type.")).toBeVisible();
      const renamed = `Renamed ${original.type_name}`;
      await edit.getByLabel("Type name").fill(renamed);
      await edit.getByRole("button", { name: "Save changes" }).click();
      await expect(edit).toBeHidden();

      await page.getByRole("button", { name: "Create record type", exact: true }).click();
      const create = page.getByRole("dialog", { name: "Create record type" });
      const vehicleType = `Vehicle training ${suffix}`;
      await chooseSelectOption(page, "Subject type", "Vehicle");
      await create.getByLabel("Type name").fill(vehicleType);
      await chooseSelectOption(page, "Renewal behavior", "One time");
      await create.getByRole("button", { name: "Create record type" }).click();
      await expect(create).toBeHidden();
      await search.fill(vehicleType);
      await expect(page.getByRole("row").filter({ hasText: vehicleType })).toContainText("Vehicle");

      await page.goto("/hr-admin/persons");
      await page.getByRole("link", { name: "Training matrix", exact: true }).click();
      await page.getByRole("searchbox", { name: "Search personnel" }).fill(personName);
      await page.getByRole("checkbox", { name: personName, exact: true }).check();
      await page.getByRole("searchbox", { name: "Search columns" }).fill(renamed);
      await page.getByRole("checkbox", { name: renamed, exact: true }).check();
      const row = page.getByRole("row", { name: new RegExp(escapeRegExp(personName)) });
      await expect(row.getByRole("cell", { name: documentNumber, exact: true })).toBeVisible();
    } finally {
      await api.dispose();
    }
  });

  test("mobile product menu stays above the navigation toolbar", async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    });
    try {
      const page = await context.newPage();
      await loginStaff(page, ADMIN_EMAIL!, ADMIN_PASSWORD!);
      await page.goto("/dashboard");
      await expect(page.getByRole("button", { name: "Open primary navigation" })).toBeVisible();
      await page.getByRole("button", { name: "Switch product" }).tap();
      await page.getByRole("menuitem", { name: "Asset Management", exact: true }).click({ trial: true, timeout: 5_000 });
      await page.getByRole("menuitem", { name: "HR/Admin", exact: true }).tap();
      await expect(page).toHaveURL(/\/hr-admin$/);
      await page.getByRole("button", { name: "Switch product" }).tap();
      await page.getByRole("menuitem", { name: "Asset Management", exact: true }).tap();
      await expect(page).toHaveURL(/\/dashboard$/);
    } finally {
      await context.close();
    }
  });

  test("record type configuration and reminder policy share matching list results", async ({ page, request }) => {
    const token = await loginApi(request);
    const search = `PW shared record type ${Date.now()}`;
    const original = await createRecordType(request, token, "PERSON", `${search} before rename`, "RENEWABLE");
    await createRecordType(request, token, "PERSON", "Unrelated policy " + Date.now(), "RENEWABLE");
    const updatedName = `${search} after rename`;
    await loginStaff(page, ADMIN_EMAIL!, ADMIN_PASSWORD!);

    const matchingRequests: string[] = [];
    page.on("request", (event) => {
      const url = new URL(event.url());
      if (event.method() === "GET" && url.pathname.endsWith("/hr-admin/compliance-record-types") &&
        url.searchParams.get("search") === search) {
        matchingRequests.push(event.url());
      }
    });
    const originalRow = page.getByRole("row").filter({ hasText: original.type_name });
    const singlePolicy = page.getByRole("heading", { name: "Matching policies 1", exact: true });
    await page.goto("/hr-admin/record-types");
    const searchedTypes = page.waitForResponse((response) => response.ok() && matchingRequests.includes(response.url()));
    await page.getByRole("searchbox", { name: "Search record types" }).fill(search);
    await searchedTypes;
    await expect(originalRow).toBeVisible();

    await page.getByRole("link", { name: "Reminder policy", exact: true }).click();
    await page.getByRole("searchbox", { name: "Search record type policies" }).fill(search);
    await expect(singlePolicy).toBeVisible();
    await expect(originalRow).toBeVisible();
    expect(matchingRequests).toHaveLength(1);

    await page.getByRole("button", { name: "Manage record types", exact: true }).click();
    await page.getByRole("searchbox", { name: "Search record types" }).fill(search);
    await originalRow.getByRole("button", { name: "Edit", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Edit record type" });
    await editor.getByLabel("Type name").fill(updatedName);
    const refreshedTypes = page.waitForResponse((response) => response.ok() && matchingRequests.includes(response.url()));
    await editor.getByRole("button", { name: "Save changes", exact: true }).click();
    await refreshedTypes;
    await expect(page.getByRole("row").filter({ hasText: updatedName })).toBeVisible();

    await page.getByRole("link", { name: "Reminder policy", exact: true }).click();
    await page.getByRole("searchbox", { name: "Search record type policies" }).fill(search);
    await expect(singlePolicy).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: updatedName })).toBeVisible();
    await expect(originalRow).toHaveCount(0);
    expect(matchingRequests).toHaveLength(2);
  });

  test("reminder editors ignore blank entries and retain explicit expiry-day reminders", async ({ page, request }) => {
    const token = await loginApi(request);
    const original = await getJson<NotificationConfiguration>(request, "/hr-admin/notification-configuration", token);
    const type = await createRecordType(request, token, "PERSON", `Reminder input ${Date.now()}`, "RENEWABLE");
    const examples = [
      { text: "30,7,", days: [30, 7] },
      { text: " 30, , 7, 0, ", days: [30, 7, 0] },
      { text: " , , ", days: [] },
    ];
    const validation = "Reminder days must be whole numbers between 0 and 3650.";
    try {
      await loginStaff(page, ADMIN_EMAIL!, ADMIN_PASSWORD!);
      await page.goto("/hr-admin/reminder-policy");
      const defaultDays = page.getByLabel("Default reminder days");
      const saveDefault = page.getByRole("button", { name: "Save policy", exact: true });
      await defaultDays.fill("30, invalid");
      await saveDefault.click();
      await expect(page.getByText(validation, { exact: true })).toBeVisible();
      for (const { text, days } of examples) {
        await defaultDays.fill(text);
        const expected = days.length > 0 ? days : [30, 7, 1];
        await expect(page.getByText(`${expected.length} reminder checkpoints`, { exact: true })).toBeVisible();
        await expect(page.getByText("On expiry date", { exact: true })).toHaveCount(days.includes(0) ? 1 : 0);
        const saved = page.waitForResponse((response) => response.url().endsWith("/hr-admin/reminder-policy") &&
          response.request().method() === "PUT");
        await saveDefault.click();
        const response = await saved;
        expect(response.status()).toBe(200);
        expect(await response.json()).toMatchObject({ default_reminder_days: expected });
      }

      await page.goto("/hr-admin/record-types");
      await page.getByRole("searchbox", { name: "Search record types" }).fill(type.type_name);
      const edit = page.getByRole("row").filter({ hasText: type.type_name }).getByRole("button", { name: "Edit", exact: true });
      const dialog = page.getByRole("dialog", { name: "Edit record type" });
      const override = dialog.getByLabel("Reminder days");
      const saveOverride = dialog.getByRole("button", { name: "Save changes", exact: true });
      const typesPath = "/hr-admin/compliance-record-types";
      await edit.click();
      await override.fill("30, -1");
      await saveOverride.click();
      await expect(dialog.getByText(validation, { exact: true })).toBeVisible();
      for (const { text, days } of examples) {
        await override.fill(text);
        await saveOverride.click();
        await expect(dialog).toBeHidden();
        const list = await getJson<{ data: { reminder_policy_days: number[] }[] }>(page.request,
          `${typesPath}?record_type_id=${type.record_type_id}`);
        expect(list.data[0].reminder_policy_days).toEqual(days);
        await edit.click();
      }
      await expect(override).toHaveValue("");
    } finally {
      await putJson(request, await loginApi(request), "/hr-admin/reminder-policy", {
        default_reminder_days: original.default_reminder_days,
      });
    }
  });

  test("HR reminder timing and recipients save independently", async ({ page }) => {
    const api = await playwrightRequest.newContext();
    let original: NotificationConfiguration | null = null;
    try {
      const token = await loginApi(api);
      original = await getJson<NotificationConfiguration>(api, "/hr-admin/notification-configuration", token);
      await restoreNotificationConfiguration(api, token, {
        ...original, email_recipients: "keep@example.com, remove@example.com", default_reminder_days: [30],
      });
      await loginStaff(page, ADMIN_EMAIL!, ADMIN_PASSWORD!);
      const destinations = await page.context().newPage();
      try {
        await page.goto("/hr-admin/reminder-policy");
        await expect(page.getByLabel("Default reminder days")).toHaveValue("30");
        await destinations.goto("/hr-admin/notification-config");
        const recipients = destinations.getByLabel("Email recipients");
        await expect(recipients).toHaveValue("keep@example.com, remove@example.com");
        const read = () => getJson<NotificationConfiguration>(page.request, "/hr-admin/notification-configuration");
        await recipients.fill("keep@example.com, <remove@example.com>");
        const rejectedSave = destinations.waitForResponse(response =>
          response.url().endsWith("/hr-admin/notification-configuration") && response.request().method() === "PUT");
        await destinations.getByRole("button", { name: "Save config" }).click();
        expect((await rejectedSave).status()).toBe(400);
        await expect(destinations.getByText('Check email recipient "<remove@example.com>".')).toBeVisible();
        expect(await read()).toMatchObject({ email_recipients: "keep@example.com, remove@example.com" });
        await recipients.fill("keep@example.com");
        await destinations.getByRole("button", { name: "Save config" }).click();
        await expect(destinations.getByText("Notification config saved")).toBeVisible();
        await page.getByLabel("Default reminder days").fill("14");
        await page.getByRole("button", { name: "Save policy" }).click();
        await expect(page.getByText("Reminder policy saved")).toBeVisible();
        expect(await read()).toMatchObject({ email_recipients: "keep@example.com", default_reminder_days: [14] });

        await recipients.fill("");
        await destinations.getByRole("button", { name: "Save config" }).click();
        await expect.poll(read).toMatchObject({ email_recipients: "", default_reminder_days: [14] });
      } finally {
        await destinations.close();
      }
    } finally {
      try {
        if (original) await restoreNotificationConfiguration(api, await loginApi(api), original);
      } finally {
        await api.dispose();
      }
    }
  });

  test.skip(
    !ADMIN_EMAIL || !ADMIN_PASSWORD,
    "Set PLAYWRIGHT_ADMIN_EMAIL and PLAYWRIGHT_ADMIN_PASSWORD to run E2E tests."
  );

  test("HR/Admin administrators manage their own users and suspension signs out an open tab", async ({ browser, page }) => {
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const adminEmail = `pw-hr-accounts-admin-${suffix}@example.com`;
    const memberEmail = `pw-hr-accounts-member-${suffix}@example.com`;
    const password = `HR-Accounts-${suffix}!`;
    const adminContext = await browser.newContext();
    const memberContext = await browser.newContext();
    const setup = await playwrightRequest.newContext();
    const created: string[] = [];

    async function createAccount(actor: Page, email: string, administrator: boolean) {
      await actor.getByRole("button", { name: "Add user" }).click();
      const dialog = actor.getByRole("dialog", { name: "Create user" });
      await dialog.getByLabel("First name").fill("Browser");
      await dialog.getByLabel("Last name").fill("Account");
      await dialog.getByLabel("Email").fill(email);
      await dialog.getByLabel("Temporary password").fill(password);
      await dialog.getByRole("button", { name: /^Role\b/ }).click();
      await expect(actor.getByRole("option", { name: "User", exact: true })).toBeVisible();
      await expect(actor.getByRole("option", { name: "Viewer", exact: true })).toBeVisible();
      if (administrator) {
        await actor.getByRole("option", { name: "Administrator", exact: true }).click();
      } else {
        await expect(actor.getByRole("option", { name: "Administrator", exact: true })).toHaveCount(0);
        await actor.getByRole("option", { name: "Viewer", exact: true }).click();
      }
      const saved = actor.waitForResponse((response) =>
        response.request().method() === "POST" && response.url().endsWith("/v1/hr-admin/users"),
      );
      await dialog.getByRole("button", { name: "Create user" }).click();
      const response = await saved;
      expect(response.status()).toBe(201);
      created.push((await response.json() as CreatedUser).user_id);
      await expect(actor.getByRole("row").filter({ hasText: email })).toBeVisible();
    }

    try {
      await loginStaff(page, ADMIN_EMAIL!, ADMIN_PASSWORD!);
      await expect(page.getByRole("button", { name: "Switch product" })).toBeVisible();
      await page.goto("/hr-admin/users");
      await createAccount(page, adminEmail, true);

      const admin = await adminContext.newPage();
      await loginStaff(admin, adminEmail, password);
      await expect(admin).toHaveURL(/\/hr-admin$/);
      await expect(admin.getByRole("button", { name: "Switch product" })).toHaveCount(0);
      await admin.goto("/administration");
      await expect(admin).toHaveURL(/\/hr-admin$/);
      const usersNavigation = admin.getByRole("navigation", { name: "Primary navigation" })
        .getByRole("link", { name: "Users", exact: true });
      await expect.poll(() =>
        usersNavigation.evaluate((link) => getComputedStyle(link, "::before").maskImage),
      ).toMatch(/^url\("data:image\/svg\+xml,/);
      await usersNavigation.click();
      const adminRow = admin.getByRole("row").filter({ hasText: adminEmail });
      await expect(adminRow.getByRole("button", { name: "Edit" })).toHaveCount(0);
      await createAccount(admin, memberEmail, false);

      const member = await memberContext.newPage();
      await loginStaff(member, memberEmail, password);
      await expect(member).toHaveURL(/\/hr-admin$/);
      await member.goto("/hr-admin/users");
      await expect(member).toHaveURL(/\/hr-admin$/);
      await expect(member.getByRole("link", { name: "Users", exact: true })).toHaveCount(0);

      await admin.getByRole("row").filter({ hasText: memberEmail }).getByRole("button", { name: "Edit" }).click();
      const edit = admin.getByRole("dialog", { name: "Edit user" });
      await expect(edit.getByRole("button", { name: /^HR\/Admin access\b/ })).toHaveCount(0);
      await edit.getByRole("button", { name: /^Status\b/ }).click();
      await admin.getByRole("option", { name: "Suspended", exact: true }).click();
      await edit.getByRole("button", { name: "Save changes" }).click();
      await expect(admin.getByRole("row").filter({ hasText: memberEmail })).toContainText("Suspended");

      await member.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(member).toHaveURL(/\/login$/);
      await expect(member.getByText("Your account is suspended.", { exact: true })).toBeVisible();
      await admin.getByRole("tab", { name: "Audit log" }).click();
      await expect(admin.getByRole("row").filter({ hasText: memberEmail }).filter({ hasText: "ACTIVE to SUSPENDED" })).toBeVisible();

      await admin.getByRole("tab", { name: "Directory" }).click();
      const memberRow = admin.getByRole("row").filter({ hasText: memberEmail });
      await memberRow.getByRole("button", { name: "Edit" }).click();
      await edit.getByRole("button", { name: /^Status\b/ }).click();
      await admin.getByRole("option", { name: "Active", exact: true }).click();
      await edit.getByRole("button", { name: "Save changes" }).click();
      await expect(memberRow.getByText("Suspended", { exact: true })).toHaveCount(0);
      await loginStaff(member, memberEmail, password);
      await page.goto("/hr-admin/users");
      const superAdminMemberRow = page.getByRole("row").filter({ hasText: memberEmail });
      const superAdminEditor = page.getByRole("dialog", { name: "Edit user" });
      const editProductAccess = async (label: "Active" | "Suspended") => {
        await superAdminMemberRow.getByRole("button", { name: "Edit" }).click();
        await superAdminEditor.getByRole("button", { name: /^HR\/Admin access\b/ }).click();
        await page.getByRole("option", { name: label, exact: true }).click();
        await superAdminEditor.getByRole("button", { name: "Save changes" }).click();
        await expect(superAdminEditor).toBeHidden();
      };
      await editProductAccess("Suspended");
      await expect(superAdminMemberRow).toContainText("Suspended");
      await member.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(member).toHaveURL(/\/login$/);
      await expect(member.getByText("Your HR/Admin access has been suspended.", { exact: true })).toBeVisible();
      await member.reload();
      await expect(member.getByText("Your HR/Admin access has been suspended.", { exact: true })).toBeVisible();
      await editProductAccess("Active");
      await expect(superAdminMemberRow).not.toContainText("Suspended");
      await loginStaff(member, memberEmail, password);
      await expect(member).toHaveURL(/\/hr-admin$/);

      const delegatedAdminRow = page.getByRole("row").filter({ hasText: adminEmail });
      await delegatedAdminRow.getByRole("button", { name: "Edit" }).click();
      await superAdminEditor.getByRole("button", { name: /^Role\b/ }).click();
      await page.getByRole("option", { name: "Viewer", exact: true }).click();
      await superAdminEditor.getByRole("button", { name: "Save changes" }).click();
      await expect(superAdminEditor).toBeHidden();
      await expect(delegatedAdminRow).toContainText("Viewer");
      await admin.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(admin).toHaveURL(/\/hr-admin$/);
      await expect(usersNavigation).toHaveCount(0);
    } finally {
      if (created.length) {
        const token = await loginApi(setup);
        for (const id of created.reverse()) await deleteIfPresent(setup, token, `/hr-admin/users/${id}`);
      }
      await Promise.all([adminContext.close(), memberContext.close(), setup.dispose()]);
    }
  });

  test("@dashboard-browse admin completes the HR/Admin product journey without AMS asset context", async ({
    page,
  }) => {
    const setupRequest = await playwrightRequest.newContext();
    const token = await loginApi(setupRequest);
    const originalConfig = await getJson<NotificationConfiguration>(
      setupRequest,
      "/hr-admin/notification-configuration",
      token
    );
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const personName = `PW HR Person ${suffix}`;
    const vehiclePlate = `PW-VEH-${suffix}`;
    const overviewPersonName = `PW Overview Person ${suffix}`;
    const overviewPerson = await postJson<{ person_id: string }>(setupRequest, token, "/hr-admin/persons", {
      person_code: `PW-OV-${suffix}`,
      full_name: overviewPersonName,
      department: "HR & Administration",
      role_title: "Coordinator",
    });
    const overviewRecordType = await createRecordType(
      setupRequest,
      token,
      "PERSON",
      `PW Overview Visa ${suffix}`,
      "RENEWABLE"
    );
    const overviewReferenceDate = new Date();
    await postJson(setupRequest, token, "/hr-admin/compliance-records", {
      subject_type: "PERSON",
      subject_id: overviewPerson.person_id,
      record_type_id: overviewRecordType.record_type_id,
      issue_date: isoDateOffset(-1, overviewReferenceDate),
      expiry_date: isoDateOffset(45, overviewReferenceDate),
      document_file: "",
      issuing_authority: "Overview Authority",
      notes: "Overview due record",
    });
    const companyRecordType = await createRecordType(
      setupRequest,
      token,
      "COMPANY",
      `PW Company License ${suffix}`,
      "ONE_TIME"
    );
    const vehicleRecordType = await createRecordType(
      setupRequest,
      token,
      "VEHICLE",
      `PW Vehicle Registration ${suffix}`,
      "RENEWABLE"
    );
    let assetRequests = 0;

    page.on("request", (request) => {
      if (request.url().includes("/v1/assets")) {
        assetRequests += 1;
      }
    });

    try {
      await loginStaff(page, ADMIN_EMAIL!, ADMIN_PASSWORD!);

      await page.goto("/hr-admin");
      await expect(page.getByRole("heading", { name: "HR/Admin overview" })).toBeVisible();
      const personsPanel = page.getByRole("button", { name: /^Persons \(/ });
      await expect(personsPanel).toHaveAttribute("aria-pressed", "false");
      await personsPanel.focus();
      await page.keyboard.press("Enter");
      await page.getByLabel("Find a person").fill(overviewPersonName);
      await page.getByRole("row").filter({ hasText: overviewPersonName }).click();
      const overviewRow = page.getByRole("row").filter({ hasText: overviewRecordType.type_name });
      await expect(overviewRow.getByText("Due now", { exact: true })).toBeVisible();
      await expect(overviewRow.getByRole("button", { name: "Renew" })).toBeVisible();
      await page.getByRole("button", { name: /^Vehicles \(/ }).hover();
      await expect(personsPanel).toHaveAttribute("aria-pressed", "true");
      await expect(overviewRow).toBeVisible();

      const assetRequestsBeforeHRAdmin = assetRequests;
      await createPersonThroughUi(page, suffix);
      await createVehicleThroughUi(page, suffix);
      const companyName = await createCompanyThroughUi(page, suffix);
      await page.goto("/hr-admin");
      await page.getByRole("button", { name: /^Companies \(/ }).click();
      await page.getByLabel("Find a company").fill(companyName);
      await page.getByRole("row").filter({ hasText: companyName }).click();
      await expect(page.getByText("This subject has no compliance records.")).toBeVisible();
      const personRecordType = await createRecordTypeThroughUi(page, suffix);

      await createRecordThroughUi(
        page,
        "PERSON",
        personName,
        personRecordType,
        "01/01/2026",
        "01/01/2028",
        "Dubai Authority"
      );

      await openRowActions(page, personRecordType);
      await page.getByRole("menuitem", { name: "Edit/Renew" }).click();
      const versionDialog = page.getByRole("dialog", { name: "Edit/Renew" });
      await expect(versionDialog).toBeVisible();
      await versionDialog
        .getByRole("textbox", { name: "Issue date" })
        .fill("01/01/2028");
      await versionDialog.getByRole("textbox", { name: "Expiry date" }).fill("01/01/2030");
      await versionDialog.getByLabel("Issuing authority").fill("Dubai Authority Renewal");
      await versionDialog.getByLabel("Notes").fill("Renewed by browser regression");
      await versionDialog.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByText("Compliance record saved")).toBeVisible();
      await expect(page.getByText(/v2/)).toBeVisible();

      await createRecordThroughUi(
        page,
        "VEHICLE",
        vehiclePlate,
        vehicleRecordType.type_name,
        "01/02/2026",
        "01/02/2027",
        "RTA"
      );
      await createRecordThroughUi(
        page,
        "COMPANY",
        companyName,
        companyRecordType.type_name,
        "01/03/2026",
        "",
        "Company Registrar"
      );

      await page.goto("/hr-admin/companies");
      await openRowActions(page, companyName);
      await page.getByText("Archive", { exact: true }).click();
      const archiveCompanyDialog = page.getByRole("dialog", { name: /Archive/ });
      await expect(archiveCompanyDialog).toBeVisible();
      await archiveCompanyDialog.getByLabel("Archive reason").fill("Company no longer used by test");
      await archiveCompanyDialog.getByRole("button", { name: "Archive company" }).click();
      await expect(archiveCompanyDialog.getByText(/Linked active compliance records: 1/)).toBeVisible();
      await archiveCompanyDialog.getByRole("button", { name: "Keep company", exact: true }).click();
      await expect(archiveCompanyDialog).toHaveCount(0);

      await page.goto("/hr-admin/records");
      await openRowActions(page, companyRecordType.type_name);
      await page.getByText("Archive", { exact: true }).click();
      const archiveLinkedRecord = page.getByRole("dialog", { name: /Archive/ });
      await archiveLinkedRecord.getByLabel("Archive reason").fill("Company record retired");
      await archiveLinkedRecord.getByRole("button", { name: "Archive record" }).click();
      await expect(page.getByText("Compliance record archived")).toBeVisible();

      await page.goto("/hr-admin/companies");
      await openRowActions(page, companyName);
      await page.getByText("Archive", { exact: true }).click();
      await archiveCompanyDialog.getByLabel("Archive reason").fill("Company no longer used by test");
      await archiveCompanyDialog.getByRole("button", { name: "Archive company" }).click();
      await expect(page.getByText("Company archived")).toBeVisible();

      const deleteDialog = page.getByRole("dialog", { name: "Permanently delete?" });
      const deleteButton = deleteDialog.getByRole("button", { name: "Permanently delete", exact: true });
      const openPermanentDelete = async (row: string) => {
        await openRowActions(page, row);
        await page.getByText("Permanently delete", { exact: true }).click();
        await expect(deleteDialog).toBeVisible();
      };
      const originalViewport = page.viewportSize();
      await page.setViewportSize({ width: 390, height: 844 });
      const openNavigation = page.getByRole("button", { name: "Open primary navigation", exact: true });
      await expect(openNavigation).toBeVisible();
      await openNavigation.click();
      await page.getByRole("button", { name: "Close primary navigation", exact: true }).click();
      await expect(openNavigation).toBeVisible();
      await openPermanentDelete(companyName);
      await expect(deleteDialog.getByText(companyName, { exact: true })).toBeVisible();
      await expect(deleteButton).toBeDisabled();
      await deleteDialog.getByLabel("Deletion reason").fill("Remove isolated fixture");
      await deleteButton.click();
      await expect(deleteDialog.getByText(/Linked compliance records: 1/)).toBeVisible();
      await deleteDialog.getByRole("button", { name: "Cancel", exact: true }).click();
      if (originalViewport) await page.setViewportSize(originalViewport);

      await page.goto("/hr-admin");
      await page.getByRole("button", { name: /^Companies \(/ }).click();
      await page.getByLabel("Find a company").fill(companyName);
      await page.getByRole("row").filter({ hasText: companyName }).click();
      const companyRecord = page.getByRole("row").filter({ hasText: companyRecordType.type_name });
      await expect(companyRecord).toContainText("Archived");
      await expect(companyRecord.getByRole("button", { name: "Renew" })).toHaveCount(0);
      await page.getByLabel("Find a company").fill("no-such-company-" + suffix);
      await expect(page.getByText("No matching subjects.")).toBeVisible();
      await expect(companyRecord).toHaveCount(0);

      await page.goto("/hr-admin/records");
      await openPermanentDelete(companyRecordType.type_name);
      await deleteDialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page.getByRole("row").filter({ hasText: companyRecordType.type_name })).toBeVisible();
      await openPermanentDelete(companyRecordType.type_name);
      await deleteDialog.getByLabel("Deletion reason").fill("Remove retired test record");
      await deleteButton.click();
      await expect(page.getByRole("row").filter({ hasText: companyRecordType.type_name })).toHaveCount(0);

      await page.goto("/hr-admin/companies");
      await openPermanentDelete(companyName);
      await deleteDialog.getByLabel("Deletion reason").fill("Remove retired test company");
      await deleteButton.click();
      await expect(page.getByRole("row").filter({ hasText: companyName })).toHaveCount(0);

      await page.goto("/hr-admin/records");
      await openRowActions(page, personRecordType);
      await page.getByText("Archive", { exact: true }).click();
      const archiveDialog = page.getByRole("dialog", { name: /Archive/ });
      await expect(archiveDialog).toBeVisible();
      await archiveDialog.getByLabel("Archive reason").fill("Superseded by test policy");
      await archiveDialog.getByRole("button", { name: "Archive record" }).click();
      await expect(page.getByText("Compliance record archived")).toBeVisible();
      await expect(page.getByText("Archived").first()).toBeVisible();

      await page.goto("/hr-admin/record-types?subject_type=VEHICLE");
      const typeSearch = page.getByRole("searchbox", { name: "Search record types" });
      await typeSearch.fill(overviewRecordType.type_name);
      await expect(page.getByRole("row").filter({ hasText: overviewRecordType.type_name })).toHaveCount(0);
      await expect(page).toHaveURL(/subject_type=VEHICLE/);
      expect(new URL(page.url()).searchParams.has("search")).toBe(false);
      await chooseSelectOption(page, "Subject group", "Persons");
      await expect(page).toHaveURL(/subject_type=PERSON/);
      await expect(page.getByRole("row").filter({ hasText: overviewRecordType.type_name })).toBeVisible();
      await page.reload();
      await expect(page.getByRole("searchbox", { name: "Search record types" })).toHaveValue("");
      await expect(page).toHaveURL(/subject_type=PERSON/);

      await page.goto("/hr-admin/reminder-policy");
      await expect(page.getByRole("heading", { name: "Reminder Policy" })).toBeVisible();
      await expect(page.getByText("Current asset")).toHaveCount(0);
      await page.getByLabel("Default reminder days").fill("66, 33, 6");
      await expect(page.getByText("66 days before expiry")).toBeVisible();
      await page.getByRole("button", { name: "Save policy" }).click();
      await expect(page.getByText("Reminder policy saved")).toBeVisible();

      await page.goto("/hr-admin/notification-config");
      await expect(page.getByRole("heading", { name: "Notification Config" })).toBeVisible();
      await expect(page.getByText("Current asset")).toHaveCount(0);
      await expect(page.getByText("Default reminder days remain 66, 33, 6.")).toBeVisible();
      await page.getByLabel("Email recipients").fill(`hr-${suffix}@example.com, ops-${suffix}@example.com`);
      await page.getByLabel("ClickUp list ID").fill(`list-${suffix}`);
      await page.getByLabel("ClickUp assignee IDs").fill("901,902");
      await expect(page.getByText("2 email recipients and 2 ClickUp assignees")).toBeVisible();
      await page.getByRole("button", { name: "Save config" }).click();
      await expect(page.getByText("Notification config saved")).toBeVisible();

      await page.reload();
      await expect(page.getByText("Default reminder days remain 66, 33, 6.")).toBeVisible();
      await expect(page.getByLabel("ClickUp list ID")).toHaveValue(`list-${suffix}`);

      await page.goto("/hr-admin/scheduler");
      await expect(page.getByRole("heading", { name: "HR/Admin scheduler" })).toBeVisible();
      await expect(page.getByText("Current asset")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Run scheduler now" })).toBeVisible();
      await page.getByRole("button", { name: "Run scheduler now" }).click();
      await expect(page.getByText(/Eligible records: .*Queued: .*Failed:/)).toBeVisible();
      await expect(page.getByRole("heading", { name: "Job audit" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Failure audit" })).toBeVisible();

      expect(assetRequests).toBe(assetRequestsBeforeHRAdmin);
    } finally {
      const restoreToken = await loginApi(setupRequest);
      await restoreNotificationConfiguration(setupRequest, restoreToken, originalConfig);
      await setupRequest.dispose();
    }
  });

  test("@dashboard-browse refreshes an open subject on the server's business-day deadline and on tab return", async ({ browser }) => {
    const api = await playwrightRequest.newContext();
    const context = await browser.newContext({ timezoneId: "America/New_York", locale: "en-US" });
    try {
      const token = await loginApi(api);
      const plate = "CLK-" + Date.now();
      const vehicle = await postJson<{ vehicle_id: string }>(api, token, "/hr-admin/vehicles", { plate_number: plate });
      const type = await createRecordType(api, token, "VEHICLE", "Clock " + plate, "RENEWABLE");
      await postJson(api, token, "/hr-admin/compliance-records", {
        subject_type: "VEHICLE", subject_id: vehicle.vehicle_id, record_type_id: type.record_type_id,
        expiry_date: "2001-11-18T18:30:00-04:00",
      });
      const page = await context.newPage();
      await loginStaff(page, ADMIN_EMAIL!, ADMIN_PASSWORD!);
      await page.clock.install();
      // Shorten only the server's scheduling hint. Counts, statuses and dates still come from PostgreSQL.
      await page.route("**/v1/hr-admin/overview", async route => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...await response.json(), refresh_after_ms: 120_000 } });
      }, { times: 1 });
      await page.goto("/hr-admin");
      await page.getByRole("button", { name: /^Vehicles \(/ }).click();
      await page.getByLabel("Find a plate or vehicle").fill(plate);
      await page.getByRole("row").filter({ hasText: plate }).click();
      const row = page.getByRole("row").filter({ hasText: type.type_name });
      await expect(row.getByText("19 Nov 2001")).toBeVisible();
      async function expectRefresh(trigger: () => Promise<void>) {
        await Promise.all([
          page.waitForResponse(r => r.url().endsWith("/hr-admin/overview") && r.ok()),
          page.waitForResponse(r => r.url().includes("/compliance-records?") && r.url().includes(vehicle.vehicle_id) && r.ok()),
          trigger(),
        ]);
        await expect(row.getByText("Expired")).toBeVisible();
      }
      await expectRefresh(() => page.clock.fastForward(121_000));
      // Chromium headless does not consistently mark background tabs hidden.
      await expectRefresh(() => page.evaluate(() => {
        document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
      }));
    } finally {
      await context.close();
      await api.dispose();
    }
  });

  test("stale directory renewal asks the user to reopen the record", async ({ browser }) => {
    const context = await browser.newContext({
      locale: "en-US", timezoneId: "UTC", reducedMotion: "reduce", viewport: { width: 1584, height: 992 },
    });
    const api = await playwrightRequest.newContext();
    try {
      const token = await loginApi(api);
      const suffix = String(Date.now());
      const plate = "H2-" + suffix;
      const vehicle = await postJson<{ vehicle_id: string }>(api, token, "/hr-admin/vehicles", {
        plate_number: plate, make: "Toyota", model: "Hilux", vehicle_year: 2024,
      });
      const kind = await createRecordType(api, token, "VEHICLE", "Renewal conflict " + suffix, "RENEWABLE");
      const { record } = await postJson<{ record: { record_id: string } }>(api, token, "/hr-admin/compliance-records", {
        subject_type: "VEHICLE", subject_id: vehicle.vehicle_id, record_type_id: kind.record_type_id,
        issue_date: "2025-01-01T00:00:00Z", expiry_date: "2026-01-01T00:00:00Z",
        document_file: "existing-document.pdf", document_number: "ORIGINAL",
      });
      const page = await context.newPage();
      await loginStaff(page, ADMIN_EMAIL!, ADMIN_PASSWORD!);
      const openDirectory = async (tab: Page) => {
        await tab.bringToFront();
        await tab.goto("/hr-admin");
        await tab.getByRole("button", { name: /^Vehicles \(/ }).click();
        await Promise.all([
          tab.waitForResponse(response => {
            const url = new URL(response.url());
            return url.pathname.endsWith("/hr-admin/vehicles") && url.searchParams.get("search") === plate && response.ok();
          }),
          tab.getByLabel("Find a plate or vehicle").fill(plate),
        ]);
        await tab.getByRole("row").filter({ hasText: plate }).click();
        const renew = tab.getByRole("row").filter({ hasText: kind.type_name }).getByRole("button", { name: "Renew", exact: true });
        await renew.click();
        return renew;
      };
      await openDirectory(page);
      const first = page.getByRole("dialog", { name: /Add version for/ });
      await expect(first.getByText("ORIGINAL", { exact: true })).toBeVisible();
      const secondTab = await context.newPage();
      const reopen = await openDirectory(secondTab);
      const stale = secondTab.getByRole("dialog", { name: /Add version for/ });
      await expect(stale.getByText("ORIGINAL", { exact: true })).toBeVisible();
      await page.bringToFront();
      const firstNumber = first.getByRole("textbox", { name: "New document number" });
      await expect(firstNumber).toBeVisible();
      await firstNumber.fill("WINNER");
      await first.getByLabel("Expiry date", { exact: true }).fill("01/01/2030");
      await first.getByRole("button", { name: "Add version" }).click();
      await expect(first).toHaveCount(0);

      await secondTab.bringToFront();
      const staleNumber = stale.getByRole("textbox", { name: "New document number" });
      await expect(staleNumber).toBeVisible();
      await staleNumber.fill("STALE");
      await stale.getByLabel("Expiry date", { exact: true }).fill("01/01/2029");
      await stale.getByRole("button", { name: "Add version" }).click();
      await expect(stale.getByText("the record changed. Reopen the editor and try again.")).toBeVisible();
      await stale.getByRole("button", { name: "Cancel" }).click();
      await reopen.click();
      await expect(stale.getByText("WINNER", { exact: true })).toBeVisible();
      await expect(stale.getByLabel("Expiry date", { exact: true })).toHaveValue("01/01/2030");
      await stale.getByRole("button", { name: "Cancel" }).click();
      const editNumber = async (tab: Page, value: string) => {
        await tab.bringToFront();
        await tab.getByRole("row").filter({ hasText: kind.type_name }).getByRole("button", { name: "Edit document number" }).click();
        const dialog = tab.getByRole("dialog", { name: "Edit document number" });
        await expect(dialog.getByRole("textbox")).toHaveValue(value);
        return dialog;
      };
      const earlier = await editNumber(secondTab, "WINNER");
      await earlier.getByRole("textbox").fill("STALE CORRECTION");
      const latest = await editNumber(page, "WINNER");
      await latest.getByRole("textbox").fill("CORRECTED");
      await latest.getByRole("button", { name: "Save document number" }).click();
      await expect(latest).toBeHidden();
      await secondTab.bringToFront();
      await earlier.getByRole("button", { name: "Save document number" }).click();
      await expect(earlier).toBeHidden();
      await expect(secondTab.getByText(/record version changed.*Reopen/)).toBeVisible();
      const confirmed = await editNumber(secondTab, "CORRECTED");
      await confirmed.getByRole("button", { name: "Cancel", exact: true }).click();
      await reopen.click();
      await expect(stale.getByText("CORRECTED", { exact: true })).toBeVisible();
      const correction = await editNumber(page, "CORRECTED");
      await correction.getByRole("textbox").fill("FINAL CORRECTION");
      await correction.getByRole("button", { name: "Save document number" }).click();
      await expect(correction).toBeHidden();
      await secondTab.bringToFront();
      await stale.getByRole("textbox", { name: "New document number" }).fill("STALE RENEWAL");
      await stale.getByLabel("Expiry date", { exact: true }).fill("01/01/2031");
      await stale.getByRole("button", { name: "Add version" }).click();
      await expect(stale.getByText("the record changed. Reopen the editor and try again.")).toBeVisible();
      await stale.getByRole("button", { name: "Cancel", exact: true }).click();
      await reopen.click();
      await expect(stale.getByText("FINAL CORRECTION", { exact: true })).toBeVisible();
      const history = await getJson<{ is_current: boolean; document_file: string }[]>(
        secondTab.request, "/hr-admin/compliance-records/" + record.record_id + "/versions");
      expect(history.map(version => version.is_current)).toEqual([true, false]);
      expect(history[0].document_file).toBe("existing-document.pdf");
    } finally {
      await context.close();
      await api.dispose();
    }
  });

  for (const zone of ["UTC", "Asia/Dubai", "America/New_York"]) {
    test("dashboard calendar dates and quick renewal in " + zone, async ({ browser }, testInfo) => {
      const api = await playwrightRequest.newContext();
      const mobile = zone === "Asia/Dubai";
      const context = await browser.newContext({
        locale: "en-US", timezoneId: zone, hasTouch: mobile, reducedMotion: "reduce",
        viewport: mobile ? { width: 390, height: 844 } : { width: 1584, height: 992 },
      });
      try {
        const token = await loginApi(api);
        const suffix = String(Date.now());
        const plate = "DB-" + suffix;
        const vehicle = await postJson<{ vehicle_id: string; updated_at: string }>(api, token, "/hr-admin/vehicles", {
          plate_number: plate, make: "Toyota", model: "Hilux", vehicle_year: 2024,
        });
        const kind = await createRecordType(api, token, "VEHICLE", "Dashboard registration " + suffix, "RENEWABLE");
        const response = await postJson<{ record: { record_id: string } }>(api, token, "/hr-admin/compliance-records", {
          subject_type: "VEHICLE", subject_id: vehicle.vehicle_id, record_type_id: kind.record_type_id,
          issue_date: "2000-11-18T22:30:00Z", expiry_date: "2001-11-18T18:30:00-04:00",
          document_file: "existing-document.pdf",
        });
        for (const [name, behavior] of [
          ["Motor insurance", "RENEWABLE"], ["Vehicle handover", "ONE_TIME"], ["Previous permit", "RENEWABLE"],
        ] as const) {
          const type = await createRecordType(api, token, "VEHICLE", name + " " + suffix, behavior);
          if (name === "Motor insurance") {
            await putJson(api, token, `/hr-admin/compliance-record-types/${type.record_type_id}`, {
              subject_type: "VEHICLE", type_name: type.type_name, renewal_behavior: "RENEWABLE",
              default_validity_months: 12, reminder_policy_days: [7], requires_document: false, active: true,
            });
          }
          const created = await postJson<{ record: { record_id: string } }>(api, token, "/hr-admin/compliance-records", {
            subject_type: "VEHICLE", subject_id: vehicle.vehicle_id, record_type_id: type.record_type_id,
            issue_date: "2000-01-01T00:00:00Z",
            expiry_date: behavior === "RENEWABLE" ? isoDateOffset(name === "Motor insurance" ? 6 : 7, new Date()) : null,
          });
          if (name === "Previous permit") {
            const archived = await api.patch(API_BASE_URL + "/hr-admin/compliance-records/" + created.record.record_id + "/archive", {
              headers: { Authorization: "Bearer " + token }, data: { archive_reason: "Replaced permit" },
            });
            expect(archived.status()).toBe(200);
          }
        }
        const overview = await getJson<{
          groups: { subject_type: string; expired_count: number; valid_count: number; expiring_soon_count: number }[];
        }>(
          api, "/hr-admin/overview", token);
        const before = overview.groups.find(group => group.subject_type === "VEHICLE")!;
        const page = await context.newPage();
        await loginStaff(page, ADMIN_EMAIL!, ADMIN_PASSWORD!);
        await page.goto("/hr-admin");
        await expect(page.getByRole("navigation", { name: "Breadcrumbs" })).toContainText("HR/Admin");
        await expect(page.locator(".hr-compliance-totals dd")).toHaveText(
          (["expired_count", "expiring_soon_count", "valid_count"] as const).map(key =>
            new Intl.NumberFormat("en-US").format(overview.groups.reduce((sum, group) => sum + group[key], 0))
          )
        );
        const chart = page.getByRole("region", { name: "Compliance dashboard" });
        await expect(chart.getByRole("heading", { name: "Compliance status" })).toBeVisible();
        await expect(chart.getByRole("application", { name: "Compliance status by subject group" })).toBeVisible();
        const legend = chart.getByRole("toolbar");
        for (const status of ["Valid", "Expiring soon", "Expired"]) {
          await expect(legend.getByRole("button", { name: status, exact: true })).toBeVisible();
        }
        await expect(page.getByLabel("Find a plate or vehicle")).toHaveCount(0);
        const fullWidth = (await chart.boundingBox())!.width;
        await chart.getByRole("button", { name: "View record counts" }).click();
        const counts = chart.getByRole("table", { name: "Compliance counts by subject group" });
        await expect(counts.getByRole("rowheader")).toHaveText(["Persons", "Vehicles", "Companies"]);
        const vehicleCounts = counts.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Vehicles" }) });
        const formatCount = (count: number) => new Intl.NumberFormat("en-US").format(count);
        await expect(vehicleCounts.getByRole("cell")).toHaveText(
          [before.valid_count, before.expiring_soon_count, before.expired_count].map(formatCount)
        );
        const groupButtons = page.getByRole("group", { name: "Subject groups" }).getByRole("button");
        await expect(groupButtons).toHaveCount(3);
        const widths = await groupButtons.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().width));
        expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(2);
        const vehicles = page.getByRole("button", { name: /^Vehicles \(/ });
        if (mobile) await vehicles.tap();
        else { await vehicles.focus(); await page.keyboard.press("Space"); }
        const search = page.getByLabel("Find a plate or vehicle");
        await expect(search).toBeVisible();
        const searchBox = (await search.boundingBox())!;
        const splitChart = (await chart.boundingBox())!;
        if (mobile) {
          expect(splitChart.y).toBeGreaterThan(searchBox.y + searchBox.height);
          expect(splitChart.width).toBeCloseTo(fullWidth, 0);
        } else {
          expect(splitChart.x).toBeGreaterThan(searchBox.x + searchBox.width);
          expect(splitChart.width).toBeLessThan(fullWidth);
        }
        await expect(counts.getByRole("rowheader")).toHaveText(["Persons", "Vehicles", "Companies"]);
        await legend.getByRole("button", { name: "Expired", exact: true }).click();
        await expect(vehicles).toHaveAttribute("aria-pressed", "true");
        await search.fill(plate);
        await page.getByRole("row").filter({ hasText: plate }).click();
        const row = page.getByRole("row").filter({ hasText: kind.type_name });
        await expect(row.getByText("Expired", { exact: true })).toBeVisible();
        await expect(row.getByRole("cell", { name: "19 Nov 2001" })).toBeVisible();
        const upcoming = page.getByRole("row").filter({ hasText: "Motor insurance " + suffix });
        await expect(upcoming.getByText("Upcoming", { exact: true })).toBeVisible();
        await expect(upcoming.getByRole("button", { name: "Renew" })).toBeVisible();
        for (const name of ["Vehicle handover", "Previous permit"]) {
          const inactiveRow = page.getByRole("row").filter({ hasText: name + " " + suffix });
          await expect(inactiveRow).toBeVisible();
          await expect(inactiveRow.getByRole("button", { name: "Renew" })).toHaveCount(0);
        }
        await testInfo.attach("vehicle-dashboard", { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
        const renew = row.getByRole("button", { name: "Renew" });
        await renew.click();
        const dialog = page.getByRole("dialog", { name: /Add version for/ });
        await expect(dialog.getByLabel("Issue date", { exact: true })).toHaveValue("19/11/2000");
        const expiry = dialog.getByLabel("Expiry date", { exact: true });
        await expect(expiry).toHaveValue("19/11/2001");
        await dialog.getByRole("button", { name: "Cancel" }).click();
        await expect(row.getByText("Expired")).toBeVisible();
        await renew.click();
        await expiry.fill("18/11/2000");
        await dialog.getByRole("button", { name: "Add version" }).click();
        await expect(dialog.getByText("Expiry date must be after issue date.")).toBeVisible();
        await expiry.fill("19/11/2099");
        if (zone === "UTC") {
          await page.route("**/compliance-records/" + response.record.record_id + "/versions", route =>
            route.fulfill({ status: 503, json: { error: "Renewal service temporarily unavailable" } }), { times: 1 });
          await dialog.getByRole("button", { name: "Add version" }).click();
          await expect(dialog.getByText("Renewal service temporarily unavailable")).toBeVisible();
          await expect(expiry).toHaveValue("19/11/2099");
        }
        await dialog.getByRole("button", { name: "Add version" }).click();
        await expect(dialog).toHaveCount(0);
        await expect(row.getByText("Valid", { exact: true })).toBeVisible();
        await expect(row.getByRole("cell", { name: "19 Nov 2099" })).toBeVisible();
        await expect(vehicles).toContainText(String(before.expired_count - 1) + " expired");
        await expect(vehicleCounts.getByRole("cell")).toHaveText(
          [before.valid_count + 1, before.expiring_soon_count, before.expired_count - 1].map(formatCount)
        );
        await expect(page.getByRole("row").filter({ hasText: plate }).getByRole("radio")).toBeChecked();
        await renew.click();
        await expect(expiry).toHaveValue("19/11/2099");
        await dialog.getByRole("button", { name: "Cancel" }).click();
        // Signing in through the UI replaces the admin's fixture token. Use the browser's current cookie.
        const history = await getJson<{ version_number: number; document_file: string; is_current: boolean }[]>(
          page.request, `/hr-admin/compliance-records/${response.record.record_id}/versions`);
        expect(history.map(v => [v.version_number, v.is_current, v.document_file])).toEqual([
          [2, true, "existing-document.pdf"], [1, false, "existing-document.pdf"],
        ]);

        if (mobile) {
          await chart.getByRole("button", { name: "All subjects" }).tap();
        } else {
          // Page heading sits outside the photo, records and chart regions.
          await page.getByRole("heading", { name: "HR/Admin overview" }).click();
        }
        await expect(vehicles).toHaveAttribute("aria-pressed", "false");
        await expect(search).toHaveCount(0);
        expect((await chart.boundingBox())!.width).toBeCloseTo(fullWidth, 0);
        await expect(counts).toBeVisible();
        await page.getByRole("button", { name: /^Companies \(/ }).click();
        await expect(page.getByLabel("Find a company")).toBeVisible();
        const showAll = chart.getByRole("button", { name: "All subjects" });
        await showAll.focus();
        await page.keyboard.press("Enter");
        await expect(page.getByRole("button", { name: /^Companies \(/ })).toBeFocused();
        await expect(page.getByLabel("Find a company")).toHaveCount(0);

        // The desktop subject list shows the event timestamp from the real API.
        await page.setViewportSize({ width: 1584, height: 992 });
        await page.goto("/hr-admin/vehicles");
        const vehicleRow = page.getByRole("row").filter({ hasText: plate });
        async function expectUpdatedAt(instant: string) {
          // Pin the expected zone explicitly. Node and Chromium can spell a zero offset differently.
          const expected = await page.evaluate(({ instant, zone }) =>
            new Intl.DateTimeFormat("en-US", {
              timeZone: zone, year: "numeric", month: "short", day: "numeric",
              hour: "numeric", minute: "2-digit", timeZoneName: "shortOffset",
            }).format(new Date(instant)), { instant, zone });
          await expect(vehicleRow).toBeVisible();
          await expect(vehicleRow.getByText(expected, { exact: true })).toBeVisible();
        }
        await expectUpdatedAt(vehicle.updated_at);
        if (zone === "America/New_York") {
          // Supplemental presentation fixtures cover both DST offsets independently of the VPS run date.
          for (const instant of ["2026-07-19T10:00:00Z", "2026-11-19T10:00:00Z"]) {
            await page.route("**/v1/hr-admin/vehicles?**", async route => {
              const response = await route.fetch();
              const body = await response.json();
              const v = body.data.find((item: {vehicle_id: string}) => item.vehicle_id === vehicle.vehicle_id);
              v.updated_at = instant;
              await route.fulfill({ response, json: body });
            }, { times: 1 });
            await page.reload();
            await expectUpdatedAt(instant);
          }
        }
      } finally {
        await context.close();
        await api.dispose();
      }
    });
  }

  test("HR/Admin USER and VIEWER see only their scoped product actions", async ({
    browser,
  }) => {
    const setupRequest = await playwrightRequest.newContext();
    const token = await loginApi(setupRequest);
    const suffix = `${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const personName = `PW Role Person ${suffix}`;
    const recordType = await createRecordType(
      setupRequest,
      token,
      "PERSON",
      `PW Role Visa ${suffix}`,
      "RENEWABLE"
    );
    const person = await postJson<{ person_id: string }>(setupRequest, token, "/hr-admin/persons", {
      person_code: `PW-ROLE-${suffix}`,
      full_name: personName,
      department: "HR & Administration",
      role_title: "Coordinator",
    });
    await postJson(setupRequest, token, "/hr-admin/compliance-records", {
      subject_type: "PERSON",
      subject_id: person.person_id,
      record_type_id: recordType.record_type_id,
      issue_date: "2026-01-01T00:00:00Z",
      expiry_date: "2028-01-01T00:00:00Z",
      document_file: "",
      issuing_authority: "Role Authority",
      notes: "Role boundary record",
    });
    const createdUsers: CreatedUser[] = [];

    try {
      const user = await createHRAdminUser(setupRequest, token, suffix, "USER");
      const viewer = await createHRAdminUser(setupRequest, token, suffix, "VIEWER");
      createdUsers.push(user, viewer);

      const userContext = await browser.newContext();
      const userPage = await userContext.newPage();
      await loginStaff(userPage, user.email, user.password);
      await userPage.goto("/hr-admin/persons");
      await expect(userPage.getByRole("button", { name: "Create person" })).toBeVisible();
      await expect(userPage.getByRole("button", { name: `Actions for ${personName}` })).toHaveCount(0);
      await expect(userPage.getByRole("button", { name: "Edit" }).first()).toBeVisible();
      await userPage.goto("/hr-admin/companies");
      await expect(userPage.getByRole("heading", { name: "Companies", exact: true })).toBeVisible();
      await expect(userPage.getByRole("button", { name: "Create company" }).first()).toBeVisible();
      await userPage.goto("/hr-admin/records");
      await expect(userPage.getByText(recordType.type_name)).toBeVisible();
      await openRowActions(userPage, recordType.type_name);
      await expect(userPage.getByRole("menuitem", { name: "Edit/Renew" })).toBeVisible();
      await expect(userPage.getByText("Archive", { exact: true })).toHaveCount(0);
      await userContext.close();

      const viewerContext = await browser.newContext();
      const viewerPage = await viewerContext.newPage();
      await loginStaff(viewerPage, viewer.email, viewer.password);
      await viewerPage.goto("/hr-admin/persons");
      await expect(viewerPage.getByText("Viewer access allows you to inspect and download records")).toBeVisible();
      await expect(viewerPage.getByRole("button", { name: "Create person" })).toHaveCount(0);
      await expect(viewerPage.getByRole("link", { name: "Training matrix" })).toHaveCount(0);
      await viewerPage.goto("/hr-admin/persons/training-matrix");
      await expect(viewerPage).toHaveURL(/\/hr-admin$/);
      await viewerPage.goto("/hr-admin/companies");
      await expect(viewerPage.getByText("Viewer access allows you to inspect and download records")).toBeVisible();
      await expect(viewerPage.getByRole("button", { name: "Create company" })).toHaveCount(0);
      await viewerPage.goto("/hr-admin/records");
      await expect(viewerPage.getByText(recordType.type_name)).toBeVisible();
      await expect(viewerPage.getByText("View only").first()).toBeVisible();
      await expect(viewerPage.getByRole("button", { name: "Create record" })).toHaveCount(0);
      await viewerContext.close();

      for (const account of [user, viewer]) {
        const context = await browser.newContext();
        const page = await context.newPage();

        await loginStaff(page, account.email, account.password);
        await page.goto("/hr-admin");
        await page.getByRole("button", { name: /^Persons \(/ }).click();
        await page.getByLabel("Find a person").fill(personName);
        await page.getByRole("row").filter({ hasText: personName }).click();
        const selectedRecord = page.getByRole("row").filter({ hasText: recordType.type_name });
        await expect(selectedRecord).toBeVisible();
        await expect(selectedRecord.getByRole("button", { name: "Renew" })).toHaveCount(account === user ? 1 : 0);

        await page.goto("/hr-admin/record-types");
        await expect(page).toHaveURL(/\/hr-admin$/);
        await expect(page.getByRole("heading", { name: "Record Types" })).toHaveCount(0);

        await page.goto("/hr-admin/reminder-policy");
        await expect(page).toHaveURL(/\/hr-admin$/);
        await expect(page.getByRole("heading", { name: "Reminder Policy" })).toHaveCount(0);

        await page.goto("/hr-admin/notification-config");
        await expect(page).toHaveURL(/\/hr-admin$/);
        await expect(page.getByRole("heading", { name: "Notification Config" })).toHaveCount(0);

        await page.goto("/hr-admin/scheduler");
        await expect(page).toHaveURL(/\/hr-admin$/);
        await expect(page.getByRole("heading", { name: "HR/Admin scheduler" })).toHaveCount(0);

        await context.close();
      }
    } finally {
      for (const user of createdUsers.reverse()) {
        await deleteIfPresent(setupRequest, token, `/hr-admin/users/${user.user_id}`);
      }
      await setupRequest.dispose();
    }
  });

  test("HR writer renews a document number and exports only the selected training matrix columns", async ({
    page,
  }, testInfo) => {
    const setupRequest = await playwrightRequest.newContext();
    const token = await loginApi(setupRequest);
    const suffix = `matrix-${Date.now()}`;
    const personName = `PW Matrix Person ${suffix}`;
    const roleTitle = "QHSE Engineer";
    const expires = "2025-11-29T21:00:00Z";
    const emiratesNumber = "000-0000-1234567-0";
    const renewedPassport = "00033779";
    const contractNumber = "PWCONTRACT-001";
    const user = await createHRAdminUser(setupRequest, token, suffix, "USER");

    try {
      const [emirates, passport, contract] = await Promise.all([
        createRecordType(setupRequest, token, "PERSON", "Residency / Emirates ID", "RENEWABLE"),
        createRecordType(setupRequest, token, "PERSON", "Passport Number", "RENEWABLE"),
        createRecordType(setupRequest, token, "PERSON", `PW Matrix Contract ${suffix}`, "RENEWABLE"),
      ]);
      const person = await postJson<{ person_id: string }>(setupRequest, token, "/hr-admin/persons", {
        full_name: personName,
        person_code: `PW-${suffix}`,
        department: "HR & Administration",
        role_title: roleTitle,
      });
      const recordBase = {
        subject_id: person.person_id, subject_type: "PERSON",
        issue_date: "2023-01-01T00:00:00Z", expiry_date: expires,
      };
      const { record } = await postJson<{ record: { record_id: string; display_id: string } }>(
        setupRequest, token, "/hr-admin/compliance-records", { ...recordBase, record_type_id: passport.record_type_id },
      );
      await postJson(setupRequest, token, "/hr-admin/compliance-records", {
        ...recordBase, record_type_id: contract.record_type_id, document_number: contractNumber,
      });

      await loginStaff(page, user.email, user.password);
      await createRecordThroughUi(page, "PERSON", personName, emirates.type_name,
        "01/01/2023", "01/01/2024", "PW Matrix Authority", emiratesNumber);
      await page.goto("/hr-admin/records");
      await page.getByRole("searchbox", { name: "Search records" }).fill(record.display_id);
      const recordActions = page.getByRole("button", { name: `Actions for ${record.display_id}`, exact: true });
      const passportRow = page.getByRole("row").filter({ has: recordActions });
      await recordActions.click();
      await page.getByRole("menuitem", { name: "Edit/Renew" }).click();
      const correction = page.getByRole("dialog", { name: "Edit/Renew" });
      await correction.getByRole("textbox", { name: "Document number" }).fill("00022468");
      await correction.getByLabel("Notes").fill("Number corrected");
      await correction.getByRole("button", { name: "Save", exact: true }).click();
      await expect(correction).toBeHidden();
      await expect(passportRow.getByRole("cell", { name: `${passport.type_name} ${record.display_id} - v1`, exact: true })).toBeVisible();

      await recordActions.click();
      await page.getByRole("menuitem", { name: "Edit/Renew" }).click();
      const renewal = page.getByRole("dialog", { name: "Edit/Renew" });
      const number = renewal.getByRole("textbox", { name: "Document number" });
      await expect(number).toHaveValue("00022468");
      await expect(renewal.getByLabel("Notes")).toHaveValue("Number corrected");
      await renewal.getByRole("textbox", { name: "Expiry date" }).fill("31/12/2029");
      await number.fill(renewedPassport);
      await renewal.getByRole("button", { name: "Save", exact: true }).click();
      await expect(renewal).toBeHidden();
      await expect(passportRow.getByRole("cell", { name: `${passport.type_name} ${record.display_id} - v2`, exact: true })).toBeVisible();

      await page.goto("/hr-admin/persons");
      await page.getByRole("link", { name: "Training matrix", exact: true }).click();
      await expect(page.getByRole("heading", { name: "PMS Training and Compliance Matrix" })).toBeVisible();
      await page.getByRole("searchbox", { name: "Search personnel" }).fill(personName);
      await page.getByRole("checkbox", { name: personName, exact: true }).check();
      const searchColumns = page.getByRole("searchbox", { name: "Search columns" });
      await searchColumns.fill(contract.type_name);
      await page.getByRole("checkbox", { name: contract.type_name, exact: true }).check();
      await searchColumns.fill(emirates.type_name);
      const emiratesColumn = page.getByRole("checkbox", { name: emirates.type_name, exact: true });
      await expect(emiratesColumn).not.toBeChecked();
      await emiratesColumn.check();
      await searchColumns.fill("Passport Number");
      const passportColumn = page.getByRole("checkbox", { name: "Passport Number", exact: true });
      await expect(passportColumn).not.toBeChecked();
      await passportColumn.check();
      const row = page.getByRole("row", { name: new RegExp(escapeRegExp(personName)) });
      await expect(row.getByRole("cell", { name: roleTitle, exact: true })).toBeVisible();
      await expect(row.getByRole("cell", { name: emiratesNumber, exact: true })).toBeVisible();
      await expect(row.getByRole("cell", { name: renewedPassport, exact: true })).toBeVisible();
      await expect(row.getByRole("cell", { name: "30 Nov 2025", exact: true })).toBeVisible();
      await expect(row.getByRole("cell", { name: "31 Dec 2029", exact: true })).toBeVisible();
      await expect(page.getByRole("columnheader", { name: "Expiry Date", exact: true })).toHaveCount(3);
      await expect(page.getByRole("columnheader", { name: "S.N", exact: true })).toHaveCount(3);

      await searchColumns.fill(emirates.type_name);
      await emiratesColumn.uncheck();
      await expect(page.getByRole("columnheader", { name: emirates.type_name, exact: true })).toHaveCount(0);
      await downloadMatrix(page, testInfo, "training-matrix-passport-only",
        [personName, roleTitle, contract.type_name, "Passport Number", "Expiry", renewedPassport, contractNumber],
        [emiratesNumber, emirates.type_name, "00022468"]);
      const narrowPages = JSON.parse(matrixLayout(testInfo.outputPath("training-matrix-passport-only.pdf")));
      expect(narrowPages).toHaveLength(1);
      expect(narrowPages[0].width).toBeCloseTo(841.89, 1);
      expect(narrowPages[0].height).toBeCloseTo(595.28, 1);
      const workbook = JSON.parse(matrixLayout(testInfo.outputPath("training-matrix-passport-only.xlsx")));
      expect(workbook.paper).toMatchObject({ fitToWidth: "1", fitToHeight: "0", orientation: "landscape" });
      expect(workbook.fit_to_page).toBe("1");
      expect(workbook.merges).toEqual(expect.arrayContaining(["A2:A3", "B2:B3", "C2:D2", "E2:F2"]));
      expect(workbook.print_titles).toContain("!$2:$3");

      await searchColumns.fill("Passport Number");
      await passportColumn.uncheck();
      await expect(page.getByRole("columnheader", { name: "Passport Number", exact: true })).toHaveCount(0);
      await downloadMatrix(page, testInfo, "training-matrix-without-id-numbers",
        [personName, roleTitle, contract.type_name, contractNumber],
        ["Passport Number", emirates.type_name, renewedPassport, emiratesNumber]);
    } finally {
      try {
        await deleteIfPresent(setupRequest, token, `/hr-admin/users/${user.user_id}`);
      } finally {
        await setupRequest.dispose();
      }
    }
  });

  test("training matrix keeps all columns on every A3 PDF page", async ({ page }, testInfo) => {
    const expiryCases = [
      { days: -1, fill: [252, 228, 228] },
      { days: 0, fill: [255, 216, 168] },
      { days: 30, fill: [255, 216, 168] },
      { days: 31, fill: [255, 245, 181] },
      { days: 60, fill: [255, 245, 181] },
      { days: 61, fill: null },
      { days: null, fill: null },
    ];
    const longNumber = "SNR" + "1234567890".repeat(8);
    const people = Array.from({ length: 132 }, (_, index) => ({
      person_id: `person-${index + 1}`, full_name: `Matrix Person ${String(index + 1).padStart(3, "0")}`,
      person_code: `P${index + 1}`, department: "",
    }));
    const types = Array.from({ length: 10 }, (_, index) => ({
      record_type_id: `type-${index + 1}`, type_name: `Record ${String(index + 1).padStart(2, "0")}`,
    }));
    await loginStaff(page, ADMIN_EMAIL!, ADMIN_PASSWORD!);
    const reference = new Date();
    await page.clock.setFixedTime(reference);
    await page.route("**/hr-admin/training-matrix", (route) => route.fulfill({ json: { people, record_types: types } }));
    await page.route("**/hr-admin/training-matrix/preview", async (route) => {
      const selection = route.request().postDataJSON() as { person_ids: string[]; record_type_ids: string[] };
      const rows = people.filter(({ person_id }) => selection.person_ids.includes(person_id))
        .flatMap(({ person_id, full_name }) =>
          (selection.record_type_ids.length ? selection.record_type_ids : [""]).map((record_type_id) => {
            const index = types.findIndex((type) => type.record_type_id === record_type_id);
            const expiry = person_id === people[0].person_id ? expiryCases[index] : undefined;
            const days = expiry ? expiry.days : 90;
            return {
              person_id, full_name, role_title: "Technician", record_type_id,
              expiry_date: record_type_id && days !== null ? isoDateOffset(days, reference).slice(0, 10) : "",
              document_number: person_id === people[0].person_id && index === 0 ? longNumber : record_type_id ? "001923" : "",
            };
          }),
        );
      await route.fulfill({ json: rows });
    });
    await page.goto("/hr-admin/persons/training-matrix");
    await page.getByRole("group", { name: "People to include" }).getByRole("checkbox", { name: "Select all", exact: true }).check();
    const columns = page.getByRole("group", { name: "Columns to include" });
    for (const type of types.slice(0, 4)) await columns.getByRole("checkbox", { name: type.type_name }).check();
    await downloadMatrix(page, testInfo, "training-matrix-a3",
      ["Record 01", "Record 04", "Matrix Person 132"], ["Record 05"], ["PDF"], reference);
    const a3 = JSON.parse(matrixLayout(testInfo.outputPath("training-matrix-a3.pdf")));
    expect(a3[0].width).toBeCloseTo(1190.55, 1);
    expect(a3[0].height).toBeCloseTo(841.89, 1);

    await columns.getByRole("checkbox", { name: "Select all", exact: true }).check();
    const matrix = page.getByRole("table", { name: "PMS Training and Compliance Matrix" });
    for (const header of ["Name", "Role title", "Record 01"]) {
      await expect(matrix.getByRole("columnheader", { name: header, exact: true })).toHaveCSS("text-align", "center");
    }
    await expect(matrix.getByRole("columnheader", { name: "Expiry Date", exact: true })).toHaveCount(types.length);
    await expect(matrix.getByRole("columnheader", { name: "S.N", exact: true })).toHaveCount(types.length);
    const firstPerson = matrix.getByRole("row").filter({ has: page.getByRole("rowheader", { name: people[0].full_name, exact: true }) });
    const cells = firstPerson.getByRole("cell");
    for (const [index, { fill }] of expiryCases.entries()) {
      const expiry = cells.nth(1 + index * 2);
      await expect(expiry).toHaveCSS("background-color", fill ? `rgb(${fill.join(", ")})` : "rgba(0, 0, 0, 0)");
    }
    await expect(cells.nth(13)).toHaveText("-");
    const serial = firstPerson.getByRole("cell", { name: longNumber, exact: true });
    await expect(serial).toHaveCSS("overflow-wrap", "anywhere");
    await expect(serial).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await downloadMatrix(page, testInfo, "training-matrix-a3-scaled",
      ["Record 01", "Record 10", "Matrix Person 001", "Matrix Person 132"], [], ["PDF"], reference);
    const pages = JSON.parse(matrixLayout(testInfo.outputPath("training-matrix-a3-scaled.pdf"))) as
      { width: number; height: number; text: string; fill_colors: number[][] }[];
    expect(pages.length).toBeGreaterThan(1);
    for (const expected of [[252, 228, 228], [255, 216, 168], [255, 245, 181]]) {
      expect(pages[0].fill_colors.some((rgb) => expected.every((channel, index) => Math.abs(channel - rgb[index]) <= 2))).toBe(true);
    }
    const renderedPeople: string[] = [];
    for (const page of pages) {
      expect(page.width).toBeCloseTo(1190.55, 1);
      expect(page.height).toBeCloseTo(841.89, 1);
      const text = page.text.split("\n");
      expect(text).toEqual(expect.arrayContaining(["Name", "Role title", ...types.map(({ type_name }) => type_name)]));
      expect(text.filter((value) => value === "Expiry Date")).toHaveLength(types.length);
      expect(text.filter((value) => value === "S.N")).toHaveLength(types.length);
      renderedPeople.push(...text.filter((value) => value.startsWith("Matrix Person")));
    }
    expect(renderedPeople).toEqual(people.map(({ full_name }) => full_name));
  });
});

test("month end expiry suggestions use the last available calendar day", () => {
  expect(addMonths("2025-01-31", 1)).toBe("2025-02-28");
  expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
  expect(addMonths("2024-02-29", 12)).toBe("2025-02-28");
  expect(addMonths("2025-08-31", 1)).toBe("2025-09-30");
  expect(addMonths("2025-04-15", 2)).toBe("2025-06-15");
});
