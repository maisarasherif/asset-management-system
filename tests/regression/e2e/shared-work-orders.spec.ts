
import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { chooseOption, maintenanceEnabled, requestMaintenance, signInForMaintenance } from "../support/maintenance-playwright";

test("Dashboard and AMS sidebar open the shared inspection and maintenance register", async ({ page, request }) => {
  test.skip(!maintenanceEnabled, "Run against the isolated maintenance stack");
  const token = await signInForMaintenance(page);
  const suffix = Date.now();
  const testName = "Shared pressure inspection " + suffix;
  const equipmentType = await requestMaintenance<{ equipment_type_id: string }>(request, token, "/equipment-type", {
    method: "POST", status: 201, data: { equipment_type_name: "Pressure gauge " + suffix, sort_order: Math.floor(suffix / 1000) },
  });
  const testType = await requestMaintenance<{ test_id: string }>(request, token, "/test-type", {
    method: "POST", status: 201, data: { test_name: testName, validity_duration: 12 },
  });
  const equipment = await requestMaintenance<{ asset_id: string }>(request, token, "/asset", {
    method: "POST", status: 201, data: { name: "Shared equipment " + suffix, status: "ACTIVE",
      asset_kind: "SINGLE_EQUIPMENT", single_equipment: { equipment_type_id: equipmentType.equipment_type_id, test_type_ids: [testType.test_id] } },
  });
  await requestMaintenance(request, token, "/maintenance/work-orders", {
    method: "POST", status: 201, data: { asset_id: equipment.asset_id, title: "Repair gauge housing", description: "Replace damaged housing" },
  });

  await page.goto(`/assets/${equipment.asset_id}`);
  await expect(page.getByRole("heading", { name: "Shared equipment " + suffix })).toBeVisible();
  await page.getByRole("link", { name: "Dashboard", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Work Orders/ })).toBeVisible();
  await expect(page.getByRole("table", { name: "Open work orders" }).getByRole("link", { name: testName, exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Repair gauge housing", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Inspection & maintenance", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Diving Systems", exact: true })).toHaveAttribute("href", "/assets");
  await page.getByRole("link", { name: "View all open work orders", exact: true }).click();
  await expect(page).toHaveURL(new RegExp("/work-orders\\?asset_id=" + equipment.asset_id));

  await chooseOption(page, page.getByRole("button", { name: /^Type/ }), "Inspection");
  await expect(page.getByRole("row", { name: new RegExp(testName) })).toBeVisible();
  await expect(page.getByRole("row", { name: /Repair gauge housing/ })).toHaveCount(0);
  await page.getByRole("link", { name: new RegExp(testName) }).click();
  await expect(page.getByRole("link", { name: "Open certificate" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Assign", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Complete work order" })).toHaveCount(0);
  await page.getByRole("button", { name: "Start work" }).click();
  await page.getByRole("dialog", { name: "Start work" }).getByRole("button", { name: "Start work" }).click();
  await expect(page.getByText(/^In progress$/i)).toBeVisible();
  await page.getByRole("link", { name: "Open certificate" }).click();
  await expect(page).toHaveURL(/\/certificates\//);
  await page.getByRole("button", { name: "Archive certificate", exact: true }).click();
  const archive = page.getByRole("dialog", { name: "Archive certificate" });
  await archive.getByRole("textbox", { name: "Archive reason" }).fill("Certificate replaced during workshop service");
  await archive.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(archive).toBeHidden();
  await expect(page.getByText("Archived", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit certificate", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Back to asset" }).click();
  const certificate = page.getByRole("link", { name: testName, exact: true });
  await expect(certificate).toBeVisible();
  await expect(page.locator(".archived-certificate-name").filter({ has: certificate })).toBeVisible();
  await page.goto(`/work-orders?asset_id=${equipment.asset_id}&type=INSPECTION`);
  const historicalInspection = page.getByRole("row").filter({ hasText: testName });
  await expect(historicalInspection).toContainText("Cancelled");
  await historicalInspection.getByRole("link", { name: new RegExp(testName) }).click();
  await expect(page.getByText("Certificate replaced during workshop service", { exact: true })).toBeVisible();
});

test("short Certificate renewal completes the prior Inspection and opens a distinct successor", async ({ page, request }) => {
  test.skip(!maintenanceEnabled, "Run against the isolated maintenance stack");
  const token = await signInForMaintenance(page);
  const suffix = randomUUID().slice(0, 8);
  const title = "Short-cycle inspection " + suffix;
  const kind = await requestMaintenance<{ equipment_type_id: string }>(request, token, "/equipment-type", {
    method: "POST", status: 201, data: { equipment_type_name: "Short-cycle gauge " + suffix, sort_order: Math.floor(Date.now() / 1000) },
  });
  const testType = await requestMaintenance<{ test_id: string }>(request, token, "/test-type", {
    method: "POST", status: 201, data: { test_name: title, validity_duration: 12 },
  });
  const asset = await requestMaintenance<{ asset_id: string }>(request, token, "/asset", {
    method: "POST", status: 201, data: { name: "Short-cycle equipment " + suffix, status: "ACTIVE",
      asset_kind: "SINGLE_EQUIPMENT", single_equipment: { equipment_type_id: kind.equipment_type_id, test_type_ids: [testType.test_id] } },
  });
  const category = await requestMaintenance<{ competency_category_id: string }>(request, token, "/competency-category", {
    method: "POST", status: 201, data: { category_code: "SC-" + suffix, category_name: "Short-cycle " + suffix, active: true },
  });
  const signer = await requestMaintenance<{ competent_person_id: string }>(request, token, "/competent-person", {
    method: "POST", status: 201, data: { full_name: "Examiner " + suffix, person_type: "Internal",
      organization: "Porto Marine", competency_category_id: category.competency_category_id, active: true },
  });
  const isolatedRegister = "/maintenance/work-orders?type=INSPECTION&asset_id=" + asset.asset_id;
  type Inspection = { work_order_id: string; certificate_id: string; status: string; issuance_id: string | null; due_date: string | null };
  const orders = () => requestMaintenance<{ data: Inspection[] }>(request, token, isolatedRegister);
  const before = await orders();
  expect(before.data).toHaveLength(1);
  const [prior] = before.data;
  expect(prior.status).toBe("OPEN");
  const dubaiDay = (offset: number) => new Date(Date.now() + (4 + offset * 24) * 3_600_000).toISOString().slice(0, 10);
  const api = process.env.PLAYWRIGHT_API_BASE_URL || "http://127.0.0.1:8080/v1";
  const expiry = dubaiDay(7);
  const multipart = {
    approval_id: randomUUID(), competent_person_id: signer.competent_person_id, issue_date: dubaiDay(0), expiry_date: expiry,
    file: { name: "short-cycle.pdf", mimeType: "application/pdf", buffer: readFileSync(resolve(__dirname, "../fixtures/sample-certificate.pdf")) },
  };
  const renew = () => request.post(api + "/certificate/" + prior.certificate_id + "/external-renewal", {
    headers: { Authorization: "Bearer " + token }, multipart,
  });
  const approved = await renew();
  expect(approved.status(), await approved.text()).toBe(200);
  const issuance = await approved.json() as { issuance_id: string };
  const after = await orders();
  expect(after.data).toHaveLength(2);
  expect(after.data.find(row => row.work_order_id === prior.work_order_id)).toMatchObject({
    status: "COMPLETED", issuance_id: issuance.issuance_id,
  });
  const successor = after.data.find(row => row.status === "OPEN");
  expect(successor).toMatchObject({ certificate_id: prior.certificate_id, due_date: expiry, issuance_id: null });
  if (!successor) throw new Error("Expected an open successor Inspection");
  expect(successor.work_order_id).not.toBe(prior.work_order_id);

  const replay = await renew();
  expect(replay.status(), await replay.text()).toBe(200);
  expect((await replay.json()).issuance_id).toBe(issuance.issuance_id);
  expect((await orders()).data.map(row => row.work_order_id).sort()).toEqual([prior.work_order_id, successor.work_order_id].sort());
  await page.goto("/work-orders/" + prior.work_order_id);
  await expect(page.getByText("Completed", { exact: true })).toBeVisible();
  await page.goto("/work-orders/" + successor.work_order_id);
  await expect(page.getByText("Open", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open certificate" })).toBeVisible();
});
