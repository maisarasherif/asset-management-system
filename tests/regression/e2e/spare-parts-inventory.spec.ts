
import { expect, test } from "@playwright/test";
import { chooseOption, maintenanceEnabled, requestMaintenance, signInForMaintenance } from "../support/maintenance-playwright";

test.describe("Spare parts inventory", () => {
  test.skip(!maintenanceEnabled, "Run against the isolated maintenance stack");

  test("the worksite picker shares project search and refreshes after a rename", async ({ page, request }) => {
    const token = await signInForMaintenance(page);
    const search = `PW store project ${Date.now()}`;
    const originalName = `${search} before rename`;
    const updatedName = `${search} after rename`;
    const project = await requestMaintenance<{ project_id: string }>(request, token, "/project", {
      method: "POST", status: 201, data: { project_name: originalName, status: "ACTIVE" },
    });
    const projectSearches: string[] = [];
    page.on("request", (event) => {
      const url = new URL(event.url());
      if (event.method() === "GET" && url.pathname.endsWith("/projects/search") && url.searchParams.get("search") === search) {
        projectSearches.push(event.url());
      }
    });

    const openProjectOptions = async () => {
      await page.getByRole("button", { name: "Add worksite store", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Add worksite store" });
      await dialog.getByRole("button", { name: /^Project\b/ }).click();
      await page.getByRole("combobox", { name: "Filter options" }).fill(search);
      return dialog;
    };

    await page.goto("/maintenance/inventory");
    const searchedProjects = page.waitForResponse((response) => response.ok() && projectSearches.includes(response.url()));
    const storeDialog = await openProjectOptions();
    await searchedProjects;
    await page.getByRole("option", { name: originalName, exact: true }).click();
    await storeDialog.getByRole("button", { name: "Cancel", exact: true }).click();

    const navigation = page.getByRole("navigation", { name: "Primary navigation" });
    const clientAccess = navigation.getByRole("link", { name: "Client Access", exact: true });
    if (!(await clientAccess.isVisible())) {
      await navigation.getByRole("button", { name: "Management", exact: true }).click();
    }
    await clientAccess.click();
    await page.getByRole("button", { name: /^Project\b.*All projects/ }).click();
    await page.getByRole("combobox", { name: "Filter options" }).fill(search);
    await expect(page.getByRole("option", { name: "All options loaded", exact: true })).toBeVisible();
    await page.getByRole("option", { name: new RegExp(`^${originalName}`) }).click();
    expect(projectSearches).toHaveLength(1);
    await page.getByRole("searchbox", { name: "Search projects" }).fill(originalName);
    await page.getByRole("row").filter({ hasText: originalName }).getByRole("button", { name: "Edit", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Edit project" });
    await editor.getByRole("textbox", { name: "Project name" }).fill(updatedName);
    await editor.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(editor).toBeHidden();

    await page.getByRole("link", { name: "Spare parts inventory", exact: true }).click();
    const reopenedStoreDialog = await openProjectOptions();
    await expect(page.getByRole("option", { name: "All options loaded", exact: true })).toBeVisible();
    await expect(page.getByRole("option", { name: updatedName, exact: true })).toBeVisible();
    await expect(page.getByRole("option", { name: originalName, exact: true })).toHaveCount(0);
    await page.getByRole("option", { name: updatedName, exact: true }).click();
    await reopenedStoreDialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(reopenedStoreDialog).toBeHidden();
    const stores = await requestMaintenance<{ project_id: string | null; name: string }[]>(request, token, "/maintenance/stores");
    expect(stores.find(({ project_id }) => project_id === project.project_id)?.name).toBe(updatedName);
  });

  test("store navigation discards count drafts and keeps a submitted count in its original store", async ({ page, request }) => {
    const token = await signInForMaintenance(page);
    const suffix = Date.now();
    const siteName = `Count worksite ${suffix}`;
    const partNumber = `CNT-${suffix}`;
    const inventory = "/maintenance/inventory";
    const stores = await requestMaintenance<{store_id: string; name: string}[]>(request, token, "/maintenance/stores");
    const warehouse = stores.find((store) => store.name === "Warehouse")!;
    const project = await requestMaintenance<{project_id: string}>(request, token, "/project", {
      method: "POST", status: 201, data: { project_name: siteName, status: "ACTIVE" },
    });
    const site = await requestMaintenance<{store_id: string}>(request, token, "/maintenance/stores", {
      method: "POST", status: 201, data: { project_id: project.project_id },
    });
    const part = await requestMaintenance<{part_id: string}>(request, token, "/maintenance/parts", {
      method: "POST", status: 201, data: { part_number: partNumber, name: "Count fixture " + suffix },
    });
    const stockPath = (store: string) => "/maintenance/stores/" + store + "/stock";
    for (const [store, quantity] of [[warehouse.store_id, 11], [site.store_id, 22]] as const) {
      await requestMaintenance(request, token, stockPath(store) + "/" + part.part_id, {
        method: "PUT", data: { store_id: store, part_id: part.part_id, version: 0, quantity, reason: "Opening count" },
      });
    }
    const read = async (store: string) => {
      const response = await requestMaintenance<{data: {quantity: number; version: number}[]}>(
        request, token, stockPath(store) + "?search=" + partNumber);
      return response.data[0];
    };

    await page.goto(inventory + "?store_id=" + warehouse.store_id);
    const row = page.getByRole("row", { name: new RegExp(partNumber) });
    await expect(row.getByRole("cell", { name: "11", exact: true })).toBeVisible();
    await chooseOption(page, page.getByRole("button", { name: /^Store/ }), siteName);
    await expect(row.getByRole("cell", { name: "22", exact: true })).toBeVisible();
    const count = page.getByRole("dialog", { name: /^Set count for/ });
    const quantity = count.getByRole("textbox", { name: "Quantity on hand" });
    const reason = count.getByRole("textbox", { name: "Count reason" });
    await row.getByRole("button", { name: "Set count" }).click();
    await expect(count.getByText(siteName, { exact: true })).toBeVisible();
    await quantity.fill("33");
    await reason.fill("Discard this draft");
    await page.goBack();
    await expect(count).toBeHidden();
    await expect(row.getByRole("cell", { name: "11", exact: true })).toBeVisible();
    expect(await read(warehouse.store_id)).toMatchObject({ version: 1, quantity: 11 });
    expect(await read(site.store_id)).toMatchObject({ version: 1, quantity: 22 });

    await page.goForward();
    await expect(row.getByRole("cell", { name: "22", exact: true })).toBeVisible();
    const history = page.getByRole("dialog", { name: /^Count history/ });
    await row.getByRole("button", { name: "Count history" }).click();
    await expect(history).toBeVisible();
    await page.goBack();
    await expect(history).toBeHidden();
    await page.goForward();
    await expect(row.getByRole("cell", { name: "22", exact: true })).toBeVisible();
    await row.getByRole("button", { name: "Set count" }).click();
    await expect(quantity).toHaveValue("22");
    await expect(reason).toHaveValue("");
    await quantity.fill("44");
    await reason.fill("Submitted before leaving");

    const target = stockPath(site.store_id) + "/" + part.part_id;
    let releaseSave = () => {};
    const gate = new Promise<void>((resolve) => { releaseSave = resolve; });
    await page.route("**" + target, async (route) => {
      await gate;
      await route.continue();
    }, { times: 1 });
    try {
      const [saveRequest] = await Promise.all([
        page.waitForRequest((update) => update.method() === "PUT" && update.url().endsWith(target)),
        count.getByRole("button", { name: "Save", exact: true }).click(),
      ]);
      expect(saveRequest.postDataJSON()).toMatchObject({ store_id: site.store_id, part_id: part.part_id, version: 1, quantity: 44 });
      await page.goBack();
      await expect(count).toBeHidden();
      const saved = page.waitForResponse((response) => response.request() === saveRequest);
      releaseSave();
      expect((await saved).ok()).toBe(true);
    } finally {
      releaseSave();
    }
    expect(await read(warehouse.store_id)).toMatchObject({ version: 1, quantity: 11 });
    expect(await read(site.store_id)).toMatchObject({ version: 2, quantity: 44 });
  });

  test("sets worksite stock, deducts usage, and retains the correction after reload", async ({ page, request }) => {
    const token = await signInForMaintenance(page);
    const suffix = Date.now();
    const projectName = `Inventory Worksite ${suffix}`;
    const partName = `Oil Filter ${suffix}`;
    const partNumber = `FLT-${suffix}`;
    const project = await requestMaintenance<{ project_id: string }>(request, token, "/project", {
      method: "POST", status: 201, data: { project_name: projectName, status: "ACTIVE" },
    });
    const asset = await requestMaintenance<{ asset_id: string }>(request, token, "/asset", {
      method: "POST", status: 201, data: { name: "Stock compressor " + suffix, status: "ACTIVE", assigned_project_id: project.project_id },
    });
    const order = await requestMaintenance<{ work_order_id: string }>(request, token, "/maintenance/work-orders", {
      method: "POST", status: 201, data: { asset_id: asset.asset_id, title: "Replace filter", description: "Filter is clogged" },
    });

    await page.goto("/maintenance/inventory");
    await page.getByRole("button", { name: "Add worksite store" }).click();
    const newStore = page.getByRole("dialog", { name: "Add worksite store" });
    await chooseOption(page, newStore.getByRole("button", { name: /Project/ }), projectName);
    await newStore.getByRole("button", { name: "Save", exact: true }).click();
    await expect(newStore).toBeHidden();
    await chooseOption(page, page.getByRole("button", { name: /^Store/ }), projectName);

    await page.getByRole("button", { name: "Add spare part" }).click();
    const newPart = page.getByRole("dialog", { name: "Add spare part" });
    await newPart.getByRole("textbox", { name: "Part number" }).fill(partNumber);
    await newPart.getByRole("textbox", { name: "Part name" }).fill(partName);
    await newPart.getByRole("button", { name: "Save", exact: true }).click();
    await expect(newPart).toBeHidden();
    const balance = page.getByRole("row", { name: new RegExp(partNumber) });
    await balance.getByRole("button", { name: "Set count" }).click();
    const count = page.getByRole("dialog", { name: "Set count for " + partName });
    await count.getByRole("textbox", { name: "Quantity on hand" }).fill("2");
    await count.getByRole("textbox", { name: "Count reason" }).fill("Opening count");
    await count.getByRole("button", { name: "Save", exact: true }).click();
    await expect(count).toBeHidden();
    const inventoryUrl = page.url();

    await page.goto(`/work-orders/${order.work_order_id}`);
    await page.getByRole("button", { name: "Record parts usage" }).click();
    const log = page.getByRole("dialog", { name: "Record parts usage" });
    await chooseOption(page, log.getByRole("button", { name: /^Store/ }), projectName);
    await chooseOption(page, log.getByRole("button", { name: /^Spare part/ }), new RegExp(partNumber));
    await log.getByRole("textbox", { name: "Quantity used" }).fill("3");
    await expect(log.getByRole("button", { name: "Save usage" })).toBeDisabled();
    await log.getByRole("textbox", { name: "Quantity used" }).fill("2");
    await log.getByRole("button", { name: "Save usage" }).click();
    await expect(log).toBeHidden();
    await page.reload();
    const usage = page.getByRole("row", { name: new RegExp(partNumber) });
    await expect(usage.getByRole("cell", { name: "2", exact: true })).toBeVisible();
    await usage.getByRole("button", { name: "Correct usage" }).click();
    const correct = page.getByRole("dialog", { name: "Correct parts usage" });
    await correct.getByRole("textbox", { name: "Corrected quantity" }).fill("1");
    await correct.getByRole("textbox", { name: "Correction reason" }).fill("One filter installed");
    await correct.getByRole("button", { name: "Save correction" }).click();
    await expect(correct).toBeHidden();

    await page.goto(`/maintenance/usage?work_order_id=${order.work_order_id}`);
    await expect(page.getByRole("row", { name: new RegExp(partNumber) }).getByRole("cell", { name: "1", exact: true })).toBeVisible();
    await page.goto(inventoryUrl);
    await expect(balance.getByRole("cell", { name: "1", exact: true })).toBeVisible();
    await balance.getByRole("button", { name: "Count history" }).click();
    await expect(page.getByRole("dialog", { name: /Count history/ }).getByText("One filter installed", { exact: true })).toBeVisible();
    await page.goto(`/work-orders/${order.work_order_id}`);
    await page.getByRole("button", { name: "Record parts usage" }).click();
    await chooseOption(page, log.getByRole("button", { name: /^Store/ }), projectName);
    await chooseOption(page, log.getByRole("button", { name: /^Spare part/ }), new RegExp(partNumber));
    await log.getByRole("textbox", { name: "Quantity used" }).fill("1");
    await log.getByRole("button", { name: "Save usage" }).click();
    await expect(log).toBeHidden();
    await page.getByRole("button", { name: "Cancel order" }).click();
    const cancel = page.getByRole("dialog", { name: "Cancel work order" });
    await cancel.getByLabel("Cancellation reason").fill("Returned to store");
    const returns = cancel.locator('input[type="number"]');
    await expect(returns).toHaveCount(2);
    await returns.nth(0).fill("1");
    await returns.nth(1).fill("1");
    await cancel.getByRole("button", { name: "Confirm cancellation" }).click();
    await expect(cancel).toBeHidden();
    await page.goto(inventoryUrl);
    await expect(balance.getByRole("cell", { name: "2", exact: true })).toBeVisible();
    await balance.getByRole("button", { name: "Count history" }).click();
    await expect(page.getByRole("dialog", { name: /Count history/ }).getByText("Work order cancellation return", { exact: true })).toHaveCount(2);
  });
});
