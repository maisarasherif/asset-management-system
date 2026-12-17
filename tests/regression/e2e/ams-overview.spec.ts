import { resolve } from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { chooseOption, maintenanceEnabled, requestMaintenance, signInForMaintenance } from "../support/maintenance-playwright";

type Equipment = { asset_id: string; display_id: string; name: string };
const photoUrl = "https://example.com/overview-asset.png";
const datasheetUrl = "https://example.com/overview-datasheet.pdf";
const dashboardCards = ["Certificate status", "Operating hours", "Work Orders", "Certificate action queue"];

async function selectAsset(page: Page, asset: Equipment) {
  await page.getByRole("button", { name: /Select asset/ }).click();
  const picker = page.getByRole("dialog", { name: /Select asset/ });
  await picker.getByRole("combobox", { name: "Filter options" }).fill(asset.name);
  const optionName = `${asset.display_id} - ${asset.name}`;
  // The picker keeps its last results while the server-side filter is debounced.
  await expect(picker.getByRole("option", { name: / - / })).toHaveText([optionName]);
  await picker.getByRole("option", { name: optionName, exact: true }).click();
  await expect(page.getByRole("heading", { name: asset.name, exact: true })).toBeVisible();
}

async function raiseRepairs(request: APIRequestContext, token: string, asset: Equipment, prefix: string) {
  for (let index = 1; index <= 6; index++) {
    await requestMaintenance(request, token, "/maintenance/work-orders", {
      method: "POST", status: 201,
      data: { asset_id: asset.asset_id, title: `${prefix} ${index}`, description: "Overview pagination fixture" },
    });
  }
}

test.describe("AMS Overview", () => {
  test.skip(!maintenanceEnabled, "Run against the isolated maintenance stack");

  test("shows the selected asset, accessible charts, service details, and certificate links", async ({ page, request }) => {
    const token = await signInForMaintenance(page);
    const suffix = Date.now();
    await page.route(photoUrl, (route) => route.fulfill({
      path: resolve(__dirname, "../fixtures/signature-sample.png"),
      contentType: "image/png",
    }));
    const project = await requestMaintenance<{ project_id: string; project_name: string }>(request, token, "/project", {
      method: "POST", status: 201, data: { project_name: `Overview project ${suffix}`, status: "ACTIVE" },
    });
    const equipmentType = await requestMaintenance<{ equipment_type_id: string }>(request, token, "/equipment-type", {
      method: "POST", status: 201,
      data: { equipment_type_name: `Overview equipment type ${suffix}`, sort_order: Math.floor(suffix / 1000) },
    });
    const testType = await requestMaintenance<{ test_id: string }>(request, token, "/test-type", {
      method: "POST", status: 201, data: { test_name: `Pending overview test ${suffix}`, validity_duration: 12 },
    });
    const asset = await requestMaintenance<Equipment>(request, token, "/asset", {
      method: "POST", status: 201,
      data: {
        name: `Overview compressor and standby offshore diving system ${suffix}`, status: "ACTIVE", asset_kind: "SINGLE_EQUIPMENT",
        assigned_project_id: project.project_id, location: "Overview workshop", datasheet: datasheetUrl, photo: photoUrl,
        description: "Compressor on standby for workshop commissioning",
        single_equipment: { equipment_type_id: equipmentType.equipment_type_id, test_type_ids: [testType.test_id] },
      },
    });
    const pending = await requestMaintenance<{ data: { component_id: string }[] }>(
      request, token, `/certificates/dashboard?asset_id=${asset.asset_id}`,
    );
    const componentId = pending.data[0].component_id;
    const dayInDubai = (offset: number) => {
      const date = new Date(Date.now() + offset * 86_400_000);
      return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(date) + "T00:00:00Z";
    };
    const certificateIds: string[] = [];
    for (const [name, days] of [["Overview valid A", 90], ["Overview valid B", 120],
      ["Overview expiring", 20], ["Overview expired", -2]] as const) {
      const certificate = await requestMaintenance<{ certificate_id: string }>(request, token, "/certificate", {
        method: "POST", status: 201,
        data: {
          component_id: componentId, test_id: testType.test_id, certificate_name: name,
          issuing_authority: "Overview lab", issue_date: dayInDubai(-90), expiry_date: dayInDubai(days),
        },
      });
      certificateIds.push(certificate.certificate_id);
    }
    await requestMaintenance(request, token, "/maintenance/plans", {
      method: "POST", status: 201,
      data: {
        asset_id: asset.asset_id, title: "Compressor service", interval_hours: 100, next_due_hours: 100,
        interval_months: 12, next_due_date: "2099-10-30", active: true,
      },
    });
    await requestMaintenance(request, token, `/asset/${asset.asset_id}/working-hours`, {
      method: "PATCH", data: { working_hours: 40 },
    });
    await requestMaintenance(request, token, "/maintenance/quarantine", {
      method: "POST", status: 201, data: { asset_id: asset.asset_id, reason: "Isolation test awaiting sign-off" },
    });

    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.reload();
    await selectAsset(page, asset);
    const sidebar = page.locator(".brand-sidebar");
    const assetSelector = sidebar.getByRole("button", { name: /Select asset/ });
    await expect(assetSelector).toContainText(asset.display_id);
    await expect(assetSelector).toContainText(asset.name);
    const configuration = sidebar.getByRole("button", { name: "Configuration", exact: true });
    const management = sidebar.getByRole("button", { name: "Management", exact: true });
    await configuration.click();
    await management.click();
    for (const control of [assetSelector, configuration, management,
      sidebar.getByRole("link", { name: "Templates", exact: true }),
      sidebar.getByRole("link", { name: "Administration", exact: true })]) {
      await control.scrollIntoViewIfNeeded();
      await expect(control).toBeInViewport();
      const insideRail = await control.evaluate((element) => {
        const rail = element.closest(".brand-sidebar")!;
        const bounds = element.getBoundingClientRect();
        const railBounds = rail.getBoundingClientRect();
        return bounds.left >= railBounds.left && bounds.right <= railBounds.left + rail.clientWidth + 1;
      });
      expect(insideRail).toBe(true);
    }
    await management.click();
    await configuration.click();
    await expect(page.getByRole("contentinfo")).toHaveCount(0);
    const assetRecord = page.locator(".dashboard-asset");
    await expect(assetRecord.getByText(asset.display_id, { exact: true })).toBeVisible();
    await expect(assetRecord.getByText("Overview workshop", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /(?:page|workspace) help/i })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /workspace help/i })).toHaveCount(0);
    const queue = page.getByRole("table", { name: "Certificate action queue" });
    await expect(queue.getByRole("row").nth(1)).toContainText("Overview expired");
    await expect(queue.getByRole("row").nth(1)).toContainText("Expired");
    await expect(queue.getByRole("columnheader")).toHaveText(["Certificate", "Status", "Expiry"]);
    await expect(queue.getByRole("rowheader").first()).toContainText(asset.name);
    await expect(page.getByRole("heading", { name: "Asset details", exact: true })).toHaveCount(0);

    const cards = page.locator(".ams-overview-grid > *");
    const assetPhoto = assetRecord.getByRole("img", { name: `Photo of ${asset.name}` });
    const updateHours = cards.nth(1).getByRole("button", { name: "Update working hours" });
    await assetPhoto.scrollIntoViewIfNeeded();
    await expect(assetPhoto).toHaveJSProperty("complete", true);
    expect(await assetPhoto.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);

    for (const width of [1440, 1024, 768, 360, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect(cards).toHaveCount(4);
      for (const [index, name] of dashboardCards.entries()) {
        await expect(cards.nth(index).getByRole("heading", { name })).toBeVisible();
      }
      const positions = await cards.evaluateAll((elements) => elements.map((element) => {
        const { left, top, width, bottom } = element.getBoundingClientRect();
        return { left, top, width, bottom };
      }));
      const [status, hours, orders, queuePosition] = positions;
      if (width > 900) {
        expect(status.left).toBeLessThan(orders.left);
        expect(status.top).toBeCloseTo(orders.top);
        expect(hours.top).toBeCloseTo(queuePosition.top);
        expect(hours.left).toBeCloseTo(status.left);
        expect(queuePosition.left).toBeCloseTo(orders.left);
        expect(status.width).toBeCloseTo(orders.width, 0);
        expect(hours.top).toBeGreaterThanOrEqual(status.bottom);
      } else {
        for (let index = 1; index < positions.length; index++) {
          expect(positions[index].left).toBeCloseTo(status.left);
          expect(positions[index].top).toBeGreaterThanOrEqual(positions[index - 1].bottom);
        }
      }
      expect(queuePosition.top).toBeGreaterThanOrEqual(orders.bottom);
      const workOrderTable = cards.nth(2).getByRole("table", { name: "Open work orders" });
      const workOrderHeaders = workOrderTable.getByRole("columnheader");
      await expect(workOrderHeaders).toHaveText(["Work order", "Equipment", "Due"]);
      const tableBounds = (await workOrderTable.boundingBox())!;
      expect(tableBounds.x + tableBounds.width).toBeLessThanOrEqual(orders.left + orders.width + 1);
      if (width > 700) {
        const queueBounds = (await queue.boundingBox())!;
        expect(queueBounds.x + queueBounds.width).toBeLessThanOrEqual(queuePosition.left + queuePosition.width + 1);
      }
    }

    await page.setViewportSize({ width: 1440, height: 1000 });
    const statusCard = cards.nth(0);
    const chart = statusCard.getByRole("application", { name: "Certificate status" });
    const validSegment = chart.getByRole("button", { name: "Valid (2)", exact: true });
    await expect(validSegment).toBeVisible();
    await expect.poll(async () => (await validSegment.boundingBox())!.height).toBeGreaterThan(260);
    await expect(chart.getByRole("button", { name: "Expiring soon (1)", exact: true })).toBeVisible();
    await expect(chart.getByRole("button", { name: "Expired (1)", exact: true })).toBeVisible();
    await expect(statusCard.getByText("Pending", { exact: true })).toHaveCount(0);
    const certificateLegend = statusCard.getByRole("list", { name: "Certificate status legend" });
    await expect(certificateLegend.getByRole("listitem")).toHaveText(["Valid", "Expiring soon", "Expired"]);
    await expect(chart.locator("line").first()).toBeVisible();
    await expect(chart.getByText("2 certificates", { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(chart.getByText("1 certificate", { exact: true }).filter({ visible: true })).toHaveCount(2);
    await expect(chart.getByText(/\d+%/)).toHaveCount(0);

    const certificateDetails = statusCard.getByRole("tooltip");
    // Cloudscape positions the visible pop-up inside a zero-size tooltip wrapper.
    const certificateDetailsRows = certificateDetails.getByRole("listitem").filter({ visible: true });
    await validSegment.hover();
    await expect(certificateDetailsRows).toHaveText([/^Count\s*2$/, /^Percentage\s*50%$/]);
    const chartTotal = statusCard.getByText("4 certificates with a validity status", { exact: true });
    await expect(chartTotal).toHaveCount(0);
    await page.mouse.move(0, 0);
    await expect(certificateDetails).toHaveCount(0);
    await chart.focus();
    await page.keyboard.press("Enter");
    await expect(certificateDetailsRows).toHaveText([/^Count\s*2$/, /^Percentage\s*50%$/]);
    await page.keyboard.press("ArrowRight");
    await expect(certificateDetailsRows).toHaveText([/^Count\s*1$/, /^Percentage\s*25%$/]);
    await expect(chartTotal).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(certificateDetails).toHaveCount(0);

    const hours = cards.nth(1);
    const hoursChart = hours.getByRole("application", { name: "Operating hours" });
    const reading = hours.locator('g[aria-label="Current reading"] [fill]');
    const serviceSegment = hours.locator('g[aria-label="Next service"] [fill]');
    const hoursLegend = hours.getByRole("toolbar", { name: "Operating hours legend" });
    const hoursTooltip = hours.getByRole("tooltip");
    await expect(hoursLegend.getByRole("button")).toHaveText(["Current reading", "Next service"]);
    await expect(hoursTooltip).toBeHidden();
    await expect(reading).toHaveAttribute("fill", "#ce3f31");
    await expect(serviceSegment).toHaveAttribute("fill", "#0972d3");
    await hoursChart.scrollIntoViewIfNeeded();
    const plotBounds = (await hoursChart.boundingBox())!;
    const readingBounds = (await reading.boundingBox())!;
    const serviceBounds = (await serviceSegment.boundingBox())!;
    expect(readingBounds.x).toBeCloseTo(serviceBounds.x, 0);
    expect(readingBounds.width).toBeCloseTo(serviceBounds.width, 0);
    expect(serviceBounds.y + serviceBounds.height).toBeLessThanOrEqual(readingBounds.y);
    expect(readingBounds.height / (readingBounds.height + serviceBounds.height)).toBeCloseTo(0.4);

    // The red bar midpoint crosses a gridline that previously intercepted hover.
    for (const bar of [readingBounds, serviceBounds]) {
      await hoursChart.hover({
        position: { x: bar.x - plotBounds.x + bar.width / 2, y: bar.y - plotBounds.y + bar.height / 2 },
      });
      await expect(hoursTooltip.getByText("40 h", { exact: true })).toBeVisible();
      await expect(hoursTooltip.getByText("100 h", { exact: true })).toBeVisible();
      await expect(hoursTooltip.getByText(/Compressor service.*60 h remaining/)).toBeVisible();
      await page.mouse.move(0, 0);
      await expect(hoursTooltip).toBeHidden();
    }
    await hoursChart.focus();
    await page.keyboard.press("ArrowRight");
    await expect(hoursTooltip.getByText("40 h", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(hoursTooltip).toBeHidden();
    await expect(assetRecord.getByText("Quarantined", { exact: false })).toBeVisible();
    await expect(assetRecord.getByText("Isolation test awaiting sign-off")).toBeVisible();
    await expect(assetRecord.getByText(project.project_name, { exact: true })).toBeVisible();
    await expect(assetRecord.getByText("Compressor on standby for workshop commissioning")).toBeVisible();
    const assetActions = page.getByRole("button", { name: "More asset actions" });
    await assetActions.click();
    await expect(page.getByRole("menuitem", { name: /Open datasheet/ })).toHaveAttribute("href", datasheetUrl);
    await page.keyboard.press("Escape");
    await expect(hours.getByText(/Compressor service due on/)).toBeVisible();

    await updateHours.click();
    const editor = page.getByRole("dialog", { name: "Update working hours" });
    await editor.getByRole("textbox", { name: "Working hours" }).fill("120");
    await editor.getByRole("textbox", { name: "Meter note" }).fill("Workshop test reading");
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(editor).toBeHidden();
    await expect(hours.getByText("Workshop test reading")).toBeVisible();
    await expect(serviceSegment).toHaveCount(0);
    await expect(hours.locator('g[aria-label="Next service"] [stroke="#0972d3"]')).toHaveCount(1);
    await hoursChart.focus();
    await page.keyboard.press("ArrowRight");
    await expect(hoursTooltip.getByText("120 h", { exact: true })).toBeVisible();
    await expect(hoursTooltip.getByText("100 h", { exact: true })).toBeVisible();
    await expect(hoursTooltip.getByText(/Threshold reached/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(hoursTooltip).toBeHidden();

    for (const [name, days] of [["Overview later A", 150], ["Overview later B", 180]] as const) {
      await requestMaintenance(request, token, "/certificate", {
        method: "POST", status: 201, data: {
          component_id: componentId, test_id: testType.test_id, certificate_name: name,
          issuing_authority: "Overview lab", issue_date: dayInDubai(-90), expiry_date: dayInDubai(days),
        },
      });
    }
    await page.reload();
    await expect(queue.locator("tbody").getByRole("row")).toHaveCount(5);
    await expect(queue.getByRole("link", { name: "Overview later A" })).toBeVisible();
    const queuePanel = cards.nth(3);
    await queuePanel.getByRole("button", { name: /^(?:Page )?2$/i }).click();
    await expect(queue.getByRole("link", { name: "Overview later B" })).toBeVisible();
    await expect(queue.getByRole("link", { name: "Overview later A" })).toHaveCount(0);
    const other = await requestMaintenance<Equipment>(request, token, "/asset", {
      method: "POST", status: 201, data: { name: `Overview backup asset ${suffix}`, status: "ACTIVE" },
    });
    await requestMaintenance(request, token, "/maintenance/work-orders", {
      method: "POST", status: 201,
      data: { asset_id: other.asset_id, title: "Backup asset repair", description: "Dashboard switching fixture" },
    });

    const workOrders = cards.nth(2);
    const queueSearch = page.getByPlaceholder("Search certificates");
    await queueSearch.fill("Overview later B");
    await expect(queue.getByRole("link", { name: "Overview later B" })).toBeVisible();
    await expect(queue.getByRole("link", { name: "Overview valid A" })).toHaveCount(0);

    // Returning to already loaded assets exercises switches without a loading screen between them.
    for (let switchCycle = 0; switchCycle < 2; switchCycle++) {
      await selectAsset(page, other);
      await expect(assetRecord).toHaveCount(1);
      await expect(cards).toHaveCount(4);
      await expect(assetRecord.getByRole("heading", { name: other.name, exact: true })).toBeVisible();
      await expect(assetRecord.getByRole("img")).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Open workspace" })).toHaveAttribute("href", "/equipment-showcase?view=unclassified");
      await expect(statusCard.getByText("No certificates with a validity status")).toBeVisible();
      await expect(hours.getByText("No hour-based service threshold")).toBeVisible();
      await expect(hours.getByText("Workshop test reading")).toHaveCount(0);
      await expect(workOrders.getByRole("link", { name: "Backup asset repair" })).toBeVisible();
      await expect(queuePanel.getByText("No certificates recorded for this asset.")).toBeVisible();
      await expect(queueSearch).toHaveValue("");

      await selectAsset(page, asset);
      await expect(assetRecord).toHaveCount(1);
      await expect(cards).toHaveCount(4);
      await expect(assetPhoto).toBeVisible();
      await expect(page.getByRole("link", { name: "Open workspace" })).toHaveAttribute(
        "href", `/equipment-showcase?equipment_type_id=${equipmentType.equipment_type_id}&asset=${asset.asset_id}`,
      );
      await expect(chart.getByRole("button", { name: "Valid (4)", exact: true })).toBeVisible();
      await expect(hours.getByText("Workshop test reading")).toBeVisible();
      await expect(workOrders.getByRole("link", { name: "View all open work orders" })).toHaveAttribute(
        "href", `/work-orders?asset_id=${asset.asset_id}&open_only=true`,
      );
      await expect(workOrders.getByRole("link", { name: "Backup asset repair" })).toHaveCount(0);
      await expect(queue.getByRole("link", { name: "Overview valid A", exact: true })).toBeVisible();
      await expect(queueSearch).toHaveValue("");
    }

    const certificates = page.getByRole("table").filter({ has: page.getByRole("columnheader", { name: "Certificate", exact: true }) });
    await expect(certificates.getByRole("link", { name: "Overview valid A", exact: true })).toHaveAttribute(
      "href", `/assets/${asset.asset_id}/components/${componentId}/certificates/${certificateIds[0]}`,
    );
    await certificates.getByRole("link", { name: "Overview valid A", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/certificates/${certificateIds[0]}$`));
    await expect(page.getByRole("heading", { name: "Overview valid A", exact: true })).toBeVisible();
  });

  test("filters and paginates open orders and resets to page one for each asset", async ({ page, request }) => {
    const token = await signInForMaintenance(page);
    const suffix = Date.now();
    const active = await requestMaintenance<Equipment>(request, token, "/asset", {
      method: "POST", status: 201, data: { name: `Overview repairs ${suffix}`, status: "ACTIVE" },
    });
    const inactive = await requestMaintenance<Equipment>(request, token, "/asset", {
      method: "POST", status: 201, data: { name: `Overview inactive ${suffix}`, status: "INACTIVE" },
    });
    const yesterday = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date(Date.now() - 86_400_000));
    await requestMaintenance(request, token, "/maintenance/plans", {
      method: "POST", status: 201, data: {
        asset_id: active.asset_id, title: "Overdue calendar service", interval_months: 12,
        next_due_date: yesterday, active: true,
      },
    });
    await requestMaintenance(request, token, "/maintenance/plans", {
      method: "POST", status: 201, data: {
        asset_id: active.asset_id, title: "Calendar service due today", interval_months: 12, active: true,
        next_due_date: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date()),
      },
    });
    await raiseRepairs(request, token, active, "Active asset repair");
    await raiseRepairs(request, token, inactive, "Inactive asset repair");

    await page.reload();
    await selectAsset(page, active);
    const cards = page.locator(".ams-overview-grid > *");
    const work = cards.nth(2);
    const orders = work.getByRole("table", { name: "Open work orders" });
    const rows = orders.locator("tbody").getByRole("row");
    const next = work.getByRole("button", { name: "Next page" });
    const filter = work.getByRole("button", { name: /Filter work orders/ });
    await expect(cards.nth(0).getByText("No certificates with a validity status")).toBeVisible();
    const hours = cards.nth(1);
    const assetRecord = page.locator(".dashboard-asset");
    await expect(hours.getByText("No hour-based service threshold")).toBeVisible();
    await expect(assetRecord.getByText("Available", { exact: false })).toBeVisible();
    await expect(hours.getByText("Overdue calendar service due on", { exact: false })).toBeVisible();
    await expect(filter).toContainText("All");
    await expect(rows).toHaveCount(5);
    const dueRow = rows.filter({ has: page.getByRole("link", { name: "Overdue calendar service", exact: true }) });
    await expect(dueRow.getByRole("cell").nth(1)).toHaveText(active.name);
    await expect(dueRow.getByRole("cell").nth(2)).toHaveText(
      await page.evaluate((date) => new Intl.DateTimeFormat(undefined, {
        month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
      }).format(new Date(date)), yesterday),
    );
    await next.click();
    await expect(rows).toHaveCount(3);
    await expect(orders.getByRole("link", { name: "Overdue calendar service" })).toHaveCount(0);
    await chooseOption(page, filter, "Maintenance only");
    await expect(rows).toHaveCount(5);
    await expect(orders.getByRole("link", { name: "Overdue calendar service" })).toBeVisible();
    await chooseOption(page, filter, "Overdue");
    await expect(rows).toHaveCount(1);
    await expect(orders.getByRole("link", { name: "Overdue calendar service" })).toBeVisible();
    await chooseOption(page, filter, "Due soon");
    await expect(rows).toHaveCount(1);
    await expect(orders.getByRole("link", { name: "Calendar service due today" })).toBeVisible();
    await chooseOption(page, filter, "All");
    await expect(rows).toHaveCount(5);
    await next.click();
    await expect(rows).toHaveCount(3);

    await selectAsset(page, inactive);
    await expect(rows).toHaveCount(5);
    await expect(rows.first()).toContainText("Inactive asset repair");
    await expect(work.getByRole("link", { name: "View all open work orders" })).toHaveAttribute(
      "href", `/work-orders?asset_id=${inactive.asset_id}&open_only=true`,
    );
    await expect(assetRecord.getByText("Inactive", { exact: true })).toBeVisible();
    await expect(assetRecord.getByRole("img", { name: `Photo of ${inactive.name}` })).toHaveCount(0);
    await page.getByRole("button", { name: "More asset actions" }).click();
    await expect(page.getByRole("menuitem", { name: /Open datasheet/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(hours.getByText("Overdue calendar service due on", { exact: false })).toHaveCount(0);
    await expect(hours.getByText("Next service", { exact: true })).toHaveCount(0);
    await expect(hours.getByText("No hour-based service threshold")).toBeVisible();
    await hours.getByRole("application", { name: "Operating hours" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(hours.getByRole("tooltip").getByText("0 h", { exact: true })).toBeVisible();
    await expect(hours.getByRole("tooltip").getByText("Next service", { exact: true })).toHaveCount(0);
  });
});
