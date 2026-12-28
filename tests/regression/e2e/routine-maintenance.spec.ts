
import { expect, test } from "@playwright/test";
import { chooseOption, maintenanceEnabled, requestMaintenance, signInForMaintenance } from "../support/maintenance-playwright";

test.describe("Central routine and non-routine maintenance", () => {
  test.skip(!maintenanceEnabled, "Run against the isolated maintenance stack");

  test("maintenance picker labels whole equipment and selects a real part from the next page", async ({ page, request }) => {
    const token = await signInForMaintenance(page);
    const equipmentName = `Picker compressor ${Date.now()}`;
    const type = await requestMaintenance<{ equipment_type_id: string }>(request, token, "/equipment-type", {
      method: "POST", status: 201, data: { equipment_type_name: equipmentName, sort_order: 25 },
    });
    const asset = await requestMaintenance<{ asset_id: string }>(request, token, "/asset", {
      method: "POST", status: 201, data: { name: equipmentName, status: "ACTIVE", equipment_type_id: type.equipment_type_id },
    });
    const scope = await requestMaintenance<{ scope_id: string }>(request, token, "/catalog-scope", {
      method: "POST", status: 201, data: { scope_name: equipmentName },
    });
    const scopePath = `/catalog-scope/${scope.scope_id}`;
    const main = await requestMaintenance<{ main_category_id: string }>(request, token, `${scopePath}/main-category`, {
      method: "POST", status: 201, data: { main_category_name: equipmentName, sort_order: 1 },
    });
    const category = await requestMaintenance<{ category_id: string; scope_category_id: string }>(request, token, `${scopePath}/category`, {
      method: "POST", status: 201, data: { main_category_id: main.main_category_id, category_name: "Motors", sort_order: 1 },
    });
    for (let i = 1; i <= 21; i++) {
      await requestMaintenance(request, token, "/component", {
        method: "POST", status: 201, data: { ...category, asset_id: asset.asset_id, name: `Drive motor ${i}`, safety_critical: "NO" },
      });
    }
    const componentPath = `/components/asset/${asset.asset_id}`;
    const pageTwo = await requestMaintenance<{ data: { component_id: string; name: string }[] }>(
      request, token, `${componentPath}?component_kind=NORMAL&page=2&limit=20`,
    );
    expect(pageTwo.data).toHaveLength(1);
    const [part] = pageTwo.data;

    const plansPath = `/maintenance/plans?asset_id=${asset.asset_id}`;
    await page.goto(plansPath);
    const dialog = page.getByRole("dialog", { name: "Add routine plan" });
    const openPicker = async () => {
      await page.getByRole("button", { name: "Add routine plan", exact: true }).click();
      await dialog.getByRole("button", { name: /^Component\b/ }).click();
    };
    const save = async (title: string) => {
      await dialog.getByRole("textbox", { name: "Plan name" }).fill(title);
      await dialog.getByRole("textbox", { name: "Interval in hours" }).fill("100");
      await dialog.getByRole("button", { name: "Save", exact: true }).click();
      await expect(dialog).toBeHidden();
    };

    await openPicker();
    await page.getByRole("option", { name: "Whole equipment", exact: true }).click();
    await save("Whole machine service");
    await openPicker();
    const certificateChoice = `${equipmentName} — whole-equipment certificate record`;
    await page.getByRole("option", { name: new RegExp(`^${certificateChoice}`) }).click();
    await expect(dialog.getByRole("button", { name: new RegExp(certificateChoice) })).toBeVisible();
    await save("Certificate record service");
    await openPicker();
    const parts = page.getByRole("option", { name: /^Drive motor / });
    await expect(parts.first()).toBeVisible();
    await parts.last().scrollIntoViewIfNeeded();
    await parts.last().hover();
    await page.mouse.wheel(0, 700);
    await page.getByRole("option", { name: new RegExp(`^${part.name}\\b`) }).click();
    await save("Motor service");

    const plans = await requestMaintenance<{ data: { title: string; component_id: string | null }[] }>(request, token, plansPath);
    expect(plans.data).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: "Whole machine service", component_id: null }),
      expect.objectContaining({ title: "Certificate record service", component_id: null }),
      expect.objectContaining({ title: "Motor service", component_id: part.component_id }),
    ]));
  });

  test("stale routine plan changes require reopening after service", async ({ page, request }) => {
    const token = await signInForMaintenance(page);
    const asset = await requestMaintenance<{ asset_id: string }>(request, token, "/asset", {
      method: "POST", status: 201, data: { name: "Plan revision fixture " + Date.now(), status: "ACTIVE" },
    });
    await requestMaintenance(request, token, "/maintenance/plans", {
      method: "POST", status: 201,
      data: { asset_id: asset.asset_id, title: "Service revision", interval_hours: 100, active: true },
    });
    await requestMaintenance(request, token, `/asset/${asset.asset_id}/working-hours`, {
      method: "PATCH", data: { working_hours: 125 },
    });
    await page.goto(`/maintenance/plans?asset_id=${asset.asset_id}`);
    const plan = page.getByRole("button", { name: "Service revision", exact: true });
    await plan.click();
    const edit = page.getByRole("dialog", { name: "Edit routine plan" });
    await expect(edit.getByRole("textbox", { name: "Next due reading" })).toHaveValue("100");

    const orders = await requestMaintenance<{ data: { work_order_id: string }[] }>(
      request, token, `/maintenance/work-orders?asset_id=${asset.asset_id}`);
    expect(orders.data).toHaveLength(1);
    await requestMaintenance(request, token, `/maintenance/work-orders/${orders.data[0].work_order_id}/complete`, {
      method: "POST", data: { notes: "Completed while the plan editor was open" },
    });
    await edit.getByRole("textbox", { name: "Plan name" }).fill("Renamed service");
    const save = edit.getByRole("button", { name: "Save", exact: true });
    await save.click();
    await expect(edit.getByText("This maintenance plan changed. Reopen it and try again.")).toBeVisible();
    await expect(save).toBeDisabled();
    await edit.getByRole("button", { name: "Cancel", exact: true }).click();

    await plan.click();
    await expect(edit.getByRole("textbox", { name: "Next due reading" })).toHaveValue("225");
    await edit.getByRole("textbox", { name: "Plan name" }).fill("Renamed service");
    await save.click();
    await expect(edit).toBeHidden();
    await expect(page.getByRole("row", { name: /Renamed service/ })).toContainText("225 h");
  });

  test("records working hours, completes two jobs, and releases the red tag", async ({ page, request }) => {
    const token = await signInForMaintenance(page);
    await page.getByRole("link", { name: "Work Orders", exact: true }).click();
    await expect(page).toHaveURL(/\/work-orders$/);
    await expect(page.getByRole("heading", { name: "Work Orders" })).toBeVisible();
    for (const [label, path] of [
      ["Routine Maintenance Plans", "/maintenance/plans"],
      ["Quarantine Zone", "/maintenance/quarantine"],
      ["Spare parts inventory", "/maintenance/inventory"],
      ["Parts usage", "/maintenance/usage"],
    ]) {
      await expect(page.getByRole("link", { name: label, exact: true })).toHaveAttribute("href", path);
    }
    await page.goto("/hr-admin");
    await expect(page.getByRole("link", { name: "HR/Admin overview" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Work Orders", exact: true })).toHaveCount(0);
    const suffix = Date.now();
    const equipment = `Service compressor ${suffix}`;
    const asset = await requestMaintenance<{ asset_id: string }>(request, token, "/asset", {
      method: "POST", status: 201, data: { name: equipment, status: "ACTIVE" },
    });

    await page.goto(`/maintenance/plans?asset_id=${asset.asset_id}`);
    await page.getByRole("button", { name: "Add routine plan" }).click();
    const plan = page.getByRole("dialog", { name: "Add routine plan" });
    await plan.getByRole("textbox", { name: "Plan name" }).fill("Oil service");
    await plan.getByRole("textbox", { name: "Interval in hours" }).fill("100");
    await plan.getByText("Red-tag equipment when due", { exact: true }).click();
    await plan.getByRole("button", { name: "Save", exact: true }).click();
    await expect(plan).toBeHidden();
    await expect(page.getByRole("row", { name: /Oil service/ })).toContainText("100 h");

    await page.goto(`/assets/${asset.asset_id}`);
    await expect(page.getByRole("button", { name: "Update working hours" })).toHaveCount(0);
    await page.getByRole("button", { name: "Open dashboard" }).click();
    await page.getByRole("button", { name: "Update working hours" }).click();
    const meter = page.getByRole("dialog", { name: "Update working hours" });
    await meter.getByRole("textbox", { name: "Working hours" }).fill("125");
    await meter.getByRole("button", { name: "Save", exact: true }).click();
    await expect(meter).toBeHidden();
    await page.goto(`/assets/${asset.asset_id}`);
    await expect(page.getByText("Red tag · Quarantined", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "View work orders" }).click();
    await expect(page).toHaveURL(new RegExp("/work-orders\\?asset_id=" + asset.asset_id));
    await expect(page.getByRole("row", { name: /Oil service/ })).toBeVisible();

    await page.getByRole("button", { name: "Raise maintenance work order", exact: true }).click();
    const raise = page.getByRole("dialog", { name: "Raise non-routine work order" });
    await raise.getByRole("textbox", { name: "Title" }).fill("Air leak");
    await raise.getByRole("textbox", { name: "Fault or work required" }).fill("Air hose leaked during inspection");
    await raise.getByText("Red-tag and block deployment", { exact: true }).click();
    await raise.getByRole("button", { name: "Raise work order" }).click();
    await expect(page.getByRole("heading", { name: "Air leak" })).toBeVisible();
    await page.getByRole("button", { name: "Complete work order" }).click();
    const fault = page.getByRole("dialog", { name: "Complete work order" });
    await fault.getByRole("textbox", { name: "Work performed" }).fill("Replaced the air hose");
    await fault.getByRole("button", { name: "Complete work order" }).click();
    await expect(fault).toBeHidden();
    await expect(page.getByText("Replaced the air hose", { exact: true })).toBeVisible();

    await page.goto(`/maintenance/quarantine?asset_id=${asset.asset_id}`);
    await page.getByRole("button", { name: /1 blocking work order/ }).click();
    const hold = page.getByRole("dialog", { name: "Quarantine details" });
    await expect(hold.getByRole("button", { name: "Green-tag equipment" })).toBeDisabled();
    await hold.getByRole("link", { name: /Oil service/ }).click();
    await page.getByRole("button", { name: "Complete work order" }).click();
    const routine = page.getByRole("dialog", { name: "Complete work order" });
    await routine.getByRole("textbox", { name: "Work performed" }).fill("Changed the service oil");
    await routine.getByRole("button", { name: "Complete work order" }).click();
    await expect(routine).toBeHidden();

    await page.goto(`/maintenance/quarantine?asset_id=${asset.asset_id}`);
    await page.getByRole("button", { name: "Release equipment" }).click();
    const release = page.getByRole("dialog", { name: "Release equipment" });
    await release.getByRole("textbox", { name: "Release notes" }).fill("Verified service and leak repair");
    const greenTag = release.getByRole("button", { name: "Green-tag equipment" });
    await expect(greenTag).toBeEnabled();
    await requestMaintenance(request, token, "/maintenance/quarantine", {
      method: "POST", status: 201, data: { asset_id: asset.asset_id, reason: "Additional pressure test report" },
    });
    await greenTag.click();
    await expect(release.getByText("Quarantine reports changed. Reopen the hold before releasing equipment.")).toBeVisible();
    await release.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Release equipment" }).click();
    await expect(release.getByText("Additional pressure test report", { exact: true })).toBeVisible();
    await release.getByRole("textbox", { name: "Release notes" }).fill("Verified service and both reports");
    await release.getByRole("button", { name: "Green-tag equipment" }).click();
    await expect(release).toBeHidden();
    await page.goto(`/assets/${asset.asset_id}`);
    await expect(page.getByText("Green tag · Available", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Routine Maintenance Plans" }).click();
    await expect(page.getByRole("row", { name: /Oil service/ })).toContainText("225 h");
  });

  test("shows a filtered equipment register across supported viewport widths", async ({ page, request }) => {
    const token = await signInForMaintenance(page);
    const asset = await requestMaintenance<{ asset_id: string }>(request, token, "/asset", {
      method: "POST", status: 201, data: { name: "Maintenance viewport fixture " + Date.now(), status: "ACTIVE" },
    });
    await page.goto(`/work-orders?asset_id=${asset.asset_id}`);
    for (const width of [320, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.getByRole("heading", { name: "Work Orders" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Raise maintenance work order", exact: true })).toBeVisible();
    }
    await page.getByRole("button", { name: "Raise maintenance work order", exact: true }).click();
    const raise = page.getByRole("dialog", { name: "Raise non-routine work order" });
    await chooseOption(page, raise.getByRole("button", { name: /Equipment/ }), /Maintenance viewport fixture/);
    await expect(raise.getByRole("textbox", { name: "Fault or work required" })).toBeVisible();
  });
  test("a technician can red-tag equipment and only an admin can release it", async ({ page, request, browser, baseURL }) => {
    const token = await signInForMaintenance(page);
    const equipment = "Technician quarantine fixture " + Date.now();
    const asset = await requestMaintenance<{ asset_id: string }>(request, token, "/asset", {
      method: "POST", status: 201, data: { name: equipment, status: "ACTIVE" },
    });
    const credentials = { email: `maint-${Date.now()}@example.test`, password: "Maintenance-Test-2026" };
    await requestMaintenance(request, token, "/user", {
      method: "POST", status: 201, data: { ...credentials, first_name: "Test", last_name: "Technician", role: "USER" },
    });
    const staffContext = await browser.newContext({ baseURL });
    try {
      const staff = await staffContext.newPage();
      await signInForMaintenance(staff, credentials);
      await staff.getByRole("link", { name: "Quarantine Zone", exact: true }).click();
      await expect(staff).toHaveURL(/\/maintenance\/quarantine$/);
      await staff.goto(`/maintenance/quarantine?asset_id=${asset.asset_id}`);
      await staff.getByRole("button", { name: "Red-tag equipment" }).click();
      const tag = staff.getByRole("dialog", { name: "Red-tag equipment" });
      await tag.getByRole("textbox", { name: "Quarantine reason" }).fill("Inspection requested");
      await tag.getByRole("button", { name: "Red-tag equipment" }).click();
      await expect(tag).toBeHidden();
      await staff.getByRole("button", { name: "View hold" }).click();
      await expect(staff.getByRole("button", { name: "Green-tag equipment" })).toBeDisabled();
    } finally {
      await staffContext.close();
    }
    await page.goto(`/maintenance/quarantine?asset_id=${asset.asset_id}`);
    await expect(page.getByRole("button", { name: "Release equipment" })).toBeVisible();
    await page.goto(`/assets/${asset.asset_id}/routine-maintenance`);
    await expect(page.getByRole("heading", { name: "Page error" })).toBeVisible();
    await expect(page.getByText("Not Found", { exact: true })).toBeVisible();
  });

});
