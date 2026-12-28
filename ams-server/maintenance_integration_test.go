package main_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"sort"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/dto"
	"github.com/maisarasherif/asset-management-system/ams-server/maintenance"
)

const maintenanceAPI = "/v1/maintenance"

func maintenanceJSON(t *testing.T, h *integrationHarness, token, method, path string, body any, want int) map[string]any {
	t.Helper()
	return decodeObject(t, performJSONRequest(t, h.router, token, method, path, body, want))
}

func TestMaintenancePlanRejectsStaleSchedule(t *testing.T) {
	const stale = "This maintenance plan changed. Reopen it and try again."
	for _, reading := range []bool{true, false} {
		name := "calendar"
		if reading {
			name = "meter"
		}
		t.Run(name, func(t *testing.T) {
			h := setupIntegrationTest(t)
			disableExternalMaintenanceNotifications(t)
			assetID := stringField(t, createAsset(t, h, map[string]any{"name": "Service " + name, "status": "ACTIVE"}), "asset_id")
			request := func(method, path string, payload any, want int) map[string]any {
				t.Helper()
				return maintenanceJSON(t, h, h.adminToken, method, path, payload, want)
			}
			path := maintenanceAPI + "/plans"
			draft := map[string]any{"asset_id": assetID, "title": "Original service", "active": true, "quarantine_when_due": true}
			dueField := "next_due_date"
			if reading {
				draft["interval_hours"], draft["next_due_hours"] = 100, 100
				dueField = "next_due_hours"
			} else {
				draft["interval_months"], draft["next_due_date"] = 6, "2000-01-31"
			}
			plan := request("POST", path, draft, 201)
			assertField(t, plan, "version", 1)
			id := stringField(t, plan, "plan_id")
			if reading {
				request("PATCH", "/v1/asset/"+assetID+"/working-hours", map[string]any{"working_hours": 125}, 200)
			}
			orderPath := maintenanceAPI + "/work-orders"
			assetFilter := "?asset_id=" + assetID
			orders := dataArray(t, request("GET", orderPath+assetFilter, nil, 200))
			if len(orders) != 1 {
				t.Fatalf("expected one due work order, got %d", len(orders))
			}
			orderID := stringField(t, orders[0], "work_order_id")
			request("POST", orderPath+"/"+orderID+"/complete", map[string]any{"notes": "Service completed"}, 200)
			holdPath := maintenanceAPI + "/quarantine"
			holds := dataArray(t, request("GET", holdPath+assetFilter, nil, 200))
			if len(holds) != 1 {
				t.Fatalf("expected one service hold, got %d", len(holds))
			}
			hold := holds[0]
			request("POST", holdPath+"/"+stringField(t, hold, "quarantine_id")+"/release",
				map[string]any{"notes": "Ready for service", "expected_report_revision": hold["report_revision"]}, 200)

			readPlan := func() map[string]any {
				return findByStringField(t, dataArray(t, request("GET", path+assetFilter, nil, 200)), "plan_id", id)
			}
			current := readPlan()
			assertField(t, current, "version", 2)
			if reading {
				assertField(t, current, dueField, 225)
			} else if date := stringField(t, current, dueField); date <= time.Now().UTC().Format(time.DateOnly) {
				t.Fatalf("calendar completion did not advance the schedule: %s", date)
			}
			notifications := "/v1/scheduler/certificate-notifications?source_type=routine_maintenance"
			before := objectField(t, request("GET", notifications, nil, 200), "meta")["total"]
			draft["title"] = "Renamed service"
			assertField(t, request("PUT", path+"/"+id, draft, 409), "error", stale)
			draft["version"] = plan["version"]
			assertField(t, request("PUT", path+"/"+id, draft, 409), "error", stale)
			after := readPlan()
			assertField(t, after, "title", "Original service")
			assertField(t, after, dueField, current[dueField])
			assertField(t, after, "version", 2)
			orders = dataArray(t, request("GET", orderPath+assetFilter, nil, 200))
			if len(orders) != 1 {
				t.Fatalf("stale save created an extra work order: %v", orders)
			}
			assertField(t, orders[0], "status", "COMPLETED")
			assertField(t, objectField(t, request("GET", holdPath+assetFilter, nil, 200), "meta"), "total", 0)
			assertField(t, objectField(t, request("GET", notifications, nil, 200), "meta"), "total", before)

			draft["version"], draft[dueField] = current["version"], current[dueField]
			saved := request("PUT", path+"/"+id, draft, 200)
			assertField(t, saved, "version", 3)
			assertField(t, saved, "title", draft["title"])
			assertField(t, saved, dueField, current[dueField])
			assertField(t, request("PUT", path+"/"+id, draft, 409), "error", stale)
		})
	}
}

func TestMaintenancePlanVersionUpgradePreservesExistingSchedule(t *testing.T) {
	h := setupIntegrationTest(t)
	assetID := stringField(t, createAsset(t, h, map[string]any{"name": "Legacy service asset", "status": "ACTIVE"}), "asset_id")
	ctx := context.Background()
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	migrate := func(direction string) {
		t.Helper()
		sql, err := os.ReadFile("db/migrations/000075_maintenance_plan_version." + direction + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := tx.Exec(ctx, string(sql)); err != nil {
			t.Fatal(err)
		}
	}
	migrate("down")
	var id uuid.UUID
	if err := tx.QueryRow(ctx, `INSERT INTO maintenance_plans (asset_id, title, interval_hours, next_due_hours, interval_months, next_due_date)
		VALUES ($1, 'Legacy service', 100, 225, 6, '2099-01-31') RETURNING plan_id`, assetID).Scan(&id); err != nil {
		t.Fatal(err)
	}
	migrate("up")
	plan, err := db.New(tx).GetMaintenancePlan(ctx, id)
	if err != nil {
		t.Fatal(err)
	}
	if plan.Version != 1 || plan.Title != "Legacy service" || plan.NextDueHours == nil || *plan.NextDueHours != 225 ||
		!plan.NextDueDate.Valid || plan.NextDueDate.Time.Format(time.DateOnly) != "2099-01-31" {
		t.Fatalf("migration did not preserve the legacy plan and its due thresholds: %+v", plan)
	}
}

func TestMaintenanceRoutinePlansAndQuarantine(t *testing.T) {
	h := setupIntegrationTest(t)
	disableExternalMaintenanceNotifications(t)
	staff := createIntegrationUserToken(t, h.pool, "Test", "Technician", "maintenance-staff@example.test", "staff-password", "USER")
	client := createIntegrationUserToken(t, h.pool, "Test", "Client", "maintenance-client@example.test", "client-password", "CLIENT")
	asset := createAsset(t, h, map[string]any{"name": "Compressor", "status": "ACTIVE"})
	id := stringField(t, asset, "asset_id")
	apiAsset := "/v1/asset/" + id
	request := func(method, path string, payload any, want int) map[string]any {
		return maintenanceJSON(t, h, h.adminToken, method, path, payload, want)
	}
	planBody := map[string]any{"asset_id": id, "title": "Oil and filter service", "interval_hours": 100, "interval_months": 12,
		"next_due_date": "2099-01-31", "quarantine_when_due": true, "active": true}
	plan := request("POST", maintenanceAPI+"/plans", planBody, 201)
	planID := stringField(t, plan, "plan_id")
	assertField(t, plan, "next_due_hours", 100)
	datePlan := request("POST", maintenanceAPI+"/plans", map[string]any{
		"asset_id": id, "title": "Calendar inspection", "interval_months": 6, "next_due_date": "2000-01-31", "active": true,
	}, 201)
	assertField(t, request("GET", apiAsset, nil, 200), "quarantined", false)
	maintenanceJSON(t, h, staff, "POST", maintenanceAPI+"/plans", planBody, 403)
	maintenanceJSON(t, h, client, "GET", maintenanceAPI+"/work-orders", nil, 403)
	projectID := ensureIntegrationProject(t, h, "Maintenance Project")
	fault := maintenanceJSON(t, h, staff, "POST", maintenanceAPI+"/work-orders", map[string]any{
		"asset_id": id, "title": "Air leak", "description": "Leak at supply hose", "quarantine": true,
	}, 201)
	faultID := stringField(t, fault, "work_order_id")

	results := make(chan int, 2)
	go func() {
		results <- maintenanceStatus(h, staff, "PATCH", apiAsset+"/working-hours", map[string]any{"working_hours": 125})
	}()
	go func() { results <- maintenanceStatus(h, h.adminToken, "POST", maintenanceAPI+"/scan", nil) }()
	for range 2 {
		if got := <-results; got != 200 {
			t.Fatalf("concurrent scan or reading returned %d", got)
		}
	}
	orderList := request("GET", maintenanceAPI+"/work-orders?asset_id="+id+"&type=ROUTINE", nil, 200)
	assertField(t, objectField(t, orderList, "meta"), "total", 2)
	var routineID string
	for _, row := range dataArray(t, orderList) {
		if row["plan_id"] == planID {
			routineID = stringField(t, row, "work_order_id")
			assertField(t, row, "due_hours", 100)
		}
	}
	if routineID == "" {
		t.Fatal("hour-based work order missing")
	}
	jobs := request("GET", "/v1/scheduler/certificate-notifications?source_type=routine_maintenance", nil, 200)
	assertField(t, objectField(t, jobs, "meta"), "total", 4)
	findByStringField(t, dataArray(t, jobs), "source_id", routineID)
	request("POST", maintenanceAPI+"/scan", nil, 200)
	request("PATCH", apiAsset, map[string]any{"assigned_project_id": projectID, "expected_assigned_project_id": ""}, 409)
	request("PUT", apiAsset, map[string]any{"name": "Compressor", "status": "ACTIVE", "assigned_project_id": projectID, "expected_assigned_project_id": ""}, 409)
	request("PATCH", apiAsset, map[string]any{"status": "MAINTENANCE"}, 400)

	holds := dataArray(t, request("GET", maintenanceAPI+"/quarantine?asset_id="+id, nil, 200))
	if len(holds) != 1 {
		t.Fatalf("expected one active hold, got %d", len(holds))
	}
	holdID := stringField(t, holds[0], "quarantine_id")
	assertField(t, holds[0], "blocking_orders", 2)
	release := maintenanceAPI + "/quarantine/" + holdID + "/release"
	maintenanceJSON(t, h, staff, "POST", release, map[string]any{"notes": "Checked", "expected_report_revision": holds[0]["report_revision"]}, 403)
	request("POST", release, map[string]any{"notes": "Checked", "expected_report_revision": holds[0]["report_revision"]}, 409)
	maintenanceJSON(t, h, staff, "POST", maintenanceAPI+"/work-orders/"+faultID+"/start", nil, 200)
	maintenanceJSON(t, h, staff, "POST", maintenanceAPI+"/work-orders/"+faultID+"/complete", map[string]any{"notes": "Replaced hose"}, 200)
	request("POST", release, map[string]any{"notes": "Checked", "expected_report_revision": holds[0]["report_revision"]}, 409)
	maintenanceJSON(t, h, staff, "POST", maintenanceAPI+"/work-orders/"+routineID+"/complete", map[string]any{"notes": "Changed oil and filters"}, 200)
	assertField(t, request("GET", apiAsset, nil, 200), "quarantined", true)
	plans := dataArray(t, request("GET", maintenanceAPI+"/plans?asset_id="+id, nil, 200))
	assertField(t, findByStringField(t, plans, "plan_id", planID), "next_due_hours", 225)
	assertField(t, findByStringField(t, plans, "plan_id", datePlan["plan_id"].(string)), "next_due_date", "2000-01-31")
	request("POST", release, map[string]any{"notes": "Checked", "expected_report_revision": holds[0]["report_revision"]}, 200)
	assertField(t, request("GET", apiAsset, nil, 200), "quarantined", false)
	request("PATCH", apiAsset, map[string]any{"assigned_project_id": projectID, "expected_assigned_project_id": ""}, 200)
	request("DELETE", apiAsset, nil, 409)
	performJSONRequest(t, h.router, h.adminToken, "GET", apiAsset+"/routine-maintenance", nil, 404)
}

func TestMaintenanceTargetPickerContract(t *testing.T) {
	h := setupIntegrationTest(t)
	disableExternalMaintenanceNotifications(t)
	typeID := createEquipmentType(t, h, "Maintenance target type", 25)
	asset := createAsset(t, h, map[string]any{
		"name": "Maintenance target compressor", "status": "ACTIVE", "equipment_type_id": typeID,
	})
	assetID := stringField(t, asset, "asset_id")
	category := createCategory(t, h, createMainCategory(t, h, "Maintenance target parts"), "Drive")
	part := createComponent(t, h, componentPayload(assetID, category, "Drive motor"))
	partID := stringField(t, part, "component_id")
	call := func(method, path string, body any, status int) map[string]any {
		t.Helper()
		return maintenanceJSON(t, h, h.adminToken, method, path, body, status)
	}
	components := "/v1/components/asset/" + assetID + "?limit=1&component_kind="
	listed := call("GET", components+"SELF", nil, 200)
	assertField(t, objectField(t, listed, "meta"), "total", 1)
	self := dataArray(t, listed)[0]
	selfID := stringField(t, self, "component_id")
	assertField(t, self, "component_kind", "SELF")
	listed = call("GET", components+"NORMAL", nil, 200)
	assertField(t, objectField(t, listed, "meta"), "total", 1)
	assertField(t, dataArray(t, listed)[0], "component_id", partID)

	var wholeHoldID string
	for _, target := range []struct {
		name            string
		input, expected any
	}{
		{"Whole equipment", nil, nil},
		{"Certificate record", selfID, nil},
		{"Drive motor", partID, partID},
	} {
		plan := call("POST", maintenanceAPI+"/plans", map[string]any{
			"asset_id": assetID, "component_id": target.input, "title": target.name, "interval_hours": 100, "active": true,
		}, 201)
		assertField(t, plan, "component_id", target.expected)
		order := call("POST", maintenanceAPI+"/work-orders", map[string]any{
			"asset_id": assetID, "component_id": target.input, "title": target.name, "description": "Verify the maintenance target",
		}, 201)
		assertField(t, order, "component_id", target.expected)
		hold := call("POST", maintenanceAPI+"/quarantine", map[string]any{
			"asset_id": assetID, "component_id": target.input, "reason": target.name,
		}, 201)
		assertField(t, hold, "component_id", target.expected)
		holdID := stringField(t, hold, "quarantine_id")
		if target.input == nil {
			wholeHoldID = holdID
		} else if (target.expected == nil) != (holdID == wholeHoldID) {
			t.Fatalf("unexpected hold %s for %s", holdID, target.name)
		}
	}
}

func TestMaintenanceComponentAvailability(t *testing.T) {
	h := setupIntegrationTest(t)
	disableExternalMaintenanceNotifications(t)
	childID, _ := createComponentFixture(t, h, "Control valve")
	childPath := "/v1/component/" + childID
	request := func(method, path string, payload any, want int) map[string]any {
		return maintenanceJSON(t, h, h.adminToken, method, path, payload, want)
	}
	component := request("GET", childPath, nil, 200)
	assetID := stringField(t, component, "asset_id")
	assetPath := "/v1/asset/" + assetID
	previousProjectID := stringField(t, request("GET", assetPath, nil, 200), "assigned_project_id")
	projectID := ensureIntegrationProject(t, h, "New Deployment")
	childHold := request("POST", maintenanceAPI+"/quarantine", map[string]any{"asset_id": assetID, "component_id": childID, "reason": "Leak"}, 201)
	assertField(t, request("GET", assetPath, nil, 200), "quarantined", false)
	assertField(t, request("GET", childPath, nil, 200), "quarantined", true)
	request("PATCH", childPath, map[string]any{"updated_at": component["updated_at"], "assigned_project_id": projectID, "expected_assigned_project_id": ""}, 409)
	request("PATCH", assetPath, map[string]any{"assigned_project_id": projectID, "expected_assigned_project_id": previousProjectID}, 200)
	parentHold := request("POST", maintenanceAPI+"/quarantine", map[string]any{"asset_id": assetID, "reason": "Workshop inspection"}, 201)
	request("PATCH", assetPath, map[string]any{"assigned_project_id": "", "expected_assigned_project_id": projectID}, 200)
	assertField(t, request("GET", assetPath, nil, 200), "quarantined", true)
	request("POST", maintenanceAPI+"/quarantine/"+stringField(t, parentHold, "quarantine_id")+"/release", map[string]any{"notes": "Inspection complete", "expected_report_revision": parentHold["report_revision"]}, 200)
	assertField(t, request("GET", assetPath, nil, 200), "quarantined", false)
	assertField(t, request("GET", childPath, nil, 200), "quarantined", true)
	request("POST", maintenanceAPI+"/quarantine/"+stringField(t, childHold, "quarantine_id")+"/release", map[string]any{"notes": "Pressure test passed", "expected_report_revision": childHold["report_revision"]}, 200)
	assertField(t, request("GET", childPath, nil, 200), "quarantined", false)
	request("DELETE", childPath, nil, 409)
}

func TestMaintenanceInventoryTransactions(t *testing.T) {
	h := setupIntegrationTest(t)
	staff := createIntegrationUserToken(t, h.pool, "Stock", "Technician", "stock-tech@example.test", "staff-password", "USER")
	request := func(method, path string, payload any, want int) map[string]any {
		return maintenanceJSON(t, h, h.adminToken, method, path, payload, want)
	}
	warehouse := decodeArray(t, performJSONRequest(t, h.router, h.adminToken, "GET", maintenanceAPI+"/stores", nil, 200))[0]
	warehouseID := stringField(t, warehouse, "store_id")
	sites := make([]string, 0, 2)
	for _, name := range []string{"Inventory Site A", "Inventory Site B"} {
		project := request("POST", "/v1/project", map[string]any{"project_name": name + uuid.NewString(), "status": "ACTIVE"}, 201)
		store := request("POST", maintenanceAPI+"/stores", map[string]any{"project_id": project["project_id"]}, 201)
		sites = append(sites, stringField(t, store, "store_id"))
	}
	part := request("POST", maintenanceAPI+"/parts", map[string]any{"part_number": "FLT-01", "name": "Oil filter"}, 201)
	partID := stringField(t, part, "part_id")
	stock := func(store string) string { return maintenanceAPI + "/stores/" + store + "/stock" }
	count := func(store, part string, quantity, version int) map[string]any {
		return map[string]any{"store_id": store, "part_id": part, "quantity": quantity, "version": version, "reason": "Stock count"}
	}
	request("PUT", stock(warehouseID)+"/"+partID, count(warehouseID, partID, 10, 0), 200)
	request("PUT", stock(sites[0])+"/"+partID, count(sites[0], partID, 1, 0), 200)
	maintenanceJSON(t, h, staff, "PUT", stock(sites[0])+"/"+partID, count(sites[0], partID, 100, 1), 403)

	// Even with the same revision in both stores, a worksite draft cannot update the warehouse.
	mismatch := request("PUT", stock(warehouseID)+"/"+partID, count(sites[0], partID, 20, 1), 409)
	assertField(t, mismatch, "error", "The store or part changed. Reopen the count form and try again")
	request("PUT", stock(sites[0])+"/"+partID, count(sites[0], uuid.NewString(), 20, 1), 409)
	request("PUT", stock(sites[0])+"/"+partID, map[string]any{"quantity": 20, "version": 1, "reason": "Old form"}, 400)
	for _, balance := range []struct {
		store    string
		quantity int
	}{{warehouseID, 10}, {sites[0], 1}} {
		current := dataArray(t, request("GET", stock(balance.store), nil, 200))[0]
		assertField(t, current, "version", 1)
		assertField(t, current, "quantity", balance.quantity)
		history := request("GET", stock(balance.store)+"/"+partID+"/changes", nil, 200)
		assertField(t, objectField(t, history, "meta"), "total", 1)
	}
	asset := createAsset(t, h, map[string]any{"name": "Inventory Compressor", "status": "ACTIVE"})
	inputs := make([]map[string]any, 2)
	orderPaths := make([]string, 2)
	for i := range inputs {
		order := request("POST", maintenanceAPI+"/work-orders", map[string]any{
			"asset_id": asset["asset_id"], "title": "Repair", "description": "Replace filter",
		}, 201)
		orderPaths[i] = maintenanceAPI + "/work-orders/" + stringField(t, order, "work_order_id")
		inputs[i] = map[string]any{"request_id": uuid.NewString(), "store_id": sites[0], "part_id": partID, "quantity": 1}
	}
	maintenanceJSON(t, h, staff, "POST", orderPaths[0]+"/usage", map[string]any{"request_id": uuid.NewString(), "store_id": sites[1], "part_id": partID, "quantity": 1}, 409)
	maintenanceJSON(t, h, staff, "POST", orderPaths[0]+"/usage", map[string]any{"request_id": uuid.NewString(), "store_id": sites[0], "part_id": partID, "quantity": 1.5}, 400)
	status := make([]int, 2)
	done := make(chan int, 2)
	for i := range inputs {
		go func() { status[i] = maintenanceStatus(h, staff, "POST", orderPaths[i]+"/usage", inputs[i]); done <- i }()
	}
	<-done
	<-done
	codes := []int{status[0], status[1]}
	sort.Ints(codes)
	if codes[0] != 201 || codes[1] != 409 {
		t.Fatalf("expected one deduction and one conflict, got %v", status)
	}
	winner := 0
	if status[1] == 201 {
		winner = 1
	}
	usage := maintenanceJSON(t, h, staff, "POST", orderPaths[winner]+"/usage", inputs[winner], 201)
	assertField(t, usage, "quantity", 1)
	assertField(t, dataArray(t, request("GET", stock(sites[0]), nil, 200))[0], "quantity", 0)
	assertField(t, dataArray(t, request("GET", stock(warehouseID), nil, 200))[0], "quantity", 10)
	assertField(t, dataArray(t, request("GET", stock(sites[1]), nil, 200))[0], "quantity", 0)

	// Force the audit INSERT at the end of a new deduction to fail. Both prior writes must roll back.
	collision := uuid.New()
	if _, err := h.pool.Exec(context.Background(), `
  INSERT INTO maintenance_stock_changes (change_id, store_id, part_id, previous_quantity, quantity, reason)
  VALUES ($1, $2, $3, 10, 10, 'Collision fixture')`, collision, warehouseID, partID); err != nil {
		t.Fatal(err)
	}
	warehouseUsage := map[string]any{"request_id": collision.String(), "store_id": warehouseID, "part_id": partID, "quantity": 2}
	maintenanceJSON(t, h, staff, "POST", orderPaths[winner]+"/usage", warehouseUsage, 409)
	assertField(t, dataArray(t, request("GET", stock(warehouseID), nil, 200))[0], "quantity", 10)
	assertField(t, objectField(t, request("GET", maintenanceAPI+"/usage?store_id="+warehouseID, nil, 200), "meta"), "total", 0)

	request("PUT", stock(sites[0])+"/"+partID, count(sites[0], partID, 10, 1), 409)
	correction := map[string]any{"request_id": uuid.NewString(), "quantity": 0, "version": 1, "reason": "Part was not installed"}
	path := maintenanceAPI + "/usage/" + stringField(t, usage, "usage_id")
	maintenanceJSON(t, h, staff, "PATCH", path, correction, 200)
	maintenanceJSON(t, h, staff, "PATCH", path, correction, 200)
	assertField(t, dataArray(t, request("GET", stock(sites[0]), nil, 200))[0], "quantity", 1)
	changes := request("GET", stock(sites[0])+"/"+partID+"/changes", nil, 200)
	assertField(t, objectField(t, changes, "meta"), "total", 3)
	ledger := request("GET", maintenanceAPI+"/usage?store_id="+sites[0]+"&part_id="+partID, nil, 200)
	assertField(t, objectField(t, ledger, "meta"), "total", 1)
	request("POST", orderPaths[winner]+"/complete", map[string]any{"notes": "Repair complete"}, 200)
	correction["request_id"] = uuid.NewString()
	correction["version"] = 2
	maintenanceJSON(t, h, staff, "PATCH", path, correction, 409)
	open := orderPaths[1-winner]
	warehouseUsage["request_id"] = uuid.NewString()
	issued := request("POST", open+"/usage", warehouseUsage, 201)
	entry := map[string]any{"usage_id": issued["usage_id"], "version": issued["version"], "quantity": 1}
	cancel := map[string]any{"notes": "Cancelled with one returned", "returns": []any{entry, entry}}
	request("POST", open+"/cancel", cancel, 400)
	assertField(t, dataArray(t, request("GET", stock(warehouseID), nil, 200))[0], "quantity", 8)
	cancel["returns"] = []any{entry}
	entry["quantity"] = -1
	request("POST", open+"/cancel", cancel, 400)
	entry["quantity"] = 1
	entry["version"] = 999
	request("POST", open+"/cancel", cancel, 409)
	entry["version"] = issued["version"]
	cancellations := make(chan int, 2)
	for i := 0; i < 2; i++ {
		go func() { cancellations <- maintenanceStatus(h, h.adminToken, "POST", open+"/cancel", cancel) }()
	}
	a, b := <-cancellations, <-cancellations
	if !((a == 200 && b == 409) || (a == 409 && b == 200)) {
		t.Fatalf("cancellation cancellations %d and %d", a, b)
	}
	request("POST", open+"/cancel", cancel, 409)
	assertField(t, dataArray(t, request("GET", stock(warehouseID), nil, 200))[0], "quantity", 9)
	assertField(t, dataArray(t, request("GET", stock(sites[0]), nil, 200))[0], "quantity", 1)
}

func TestMaintenanceCancellationLocksSharedStockInOrder(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	actor := signingActor(t, h)
	service := maintenance.Service{Pool: h.pool}
	call := func(method, path string, body any, status int) map[string]any {
		t.Helper()
		return maintenanceJSON(t, h, h.adminToken, method, maintenanceAPI+path, body, status)
	}
	warehouse := decodeArray(t, performJSONRequest(t, h.router, h.adminToken, "GET", maintenanceAPI+"/stores", nil, 200))[0]
	storeID := stringField(t, warehouse, "store_id")
	parts := []string{
		stringField(t, call("POST", "/parts", map[string]any{"part_number": "LOCK-1", "name": "Filter"}, 201), "part_id"),
		stringField(t, call("POST", "/parts", map[string]any{"part_number": "LOCK-2", "name": "Gasket"}, 201), "part_id"),
	}
	sort.Strings(parts)
	for _, part := range parts {
		call("PUT", "/stores/"+storeID+"/stock/"+part, map[string]any{
			"store_id": storeID, "part_id": part, "quantity": 20, "version": 0, "reason": "Opening balance",
		}, 200)
	}
	var orders [2]uuid.UUID
	var returns [2][]dto.PartReturn
	for i, orderParts := range [][]string{{parts[0], parts[1], parts[0]}, {parts[1], parts[0]}} {
		asset := createAsset(t, h, map[string]any{"name": "Cancellation fixture " + uuid.NewString(), "status": "ACTIVE"})
		order := call("POST", "/work-orders", map[string]any{"asset_id": asset["asset_id"], "title": "Replace parts", "description": "Test shared stock"}, 201)
		orders[i] = uuid.MustParse(stringField(t, order, "work_order_id"))
		for _, part := range orderParts {
			usage := call("POST", "/work-orders/"+orders[i].String()+"/usage", map[string]any{
				"request_id": uuid.NewString(), "store_id": storeID, "part_id": part, "quantity": 2,
			}, 201)
			returns[i] = append(returns[i], dto.PartReturn{
				UsageID: uuid.MustParse(stringField(t, usage, "usage_id")), Version: 1, Quantity: 1,
			})
		}
	}

	stale := append([]dto.PartReturn(nil), returns[0]...)
	stale[len(stale)-1].Version++
	call("POST", "/work-orders/"+orders[0].String()+"/cancel", dto.WorkOrderAction{Notes: "Stale return", Returns: stale}, 409)
	assertField(t, call("GET", "/work-orders/"+orders[0].String(), nil, 200), "status", "OPEN")
	assertBalances := func(want ...int64) {
		t.Helper()
		for i, part := range parts {
			var quantity int64
			if err := h.pool.QueryRow(ctx, "SELECT quantity FROM maintenance_stock WHERE store_id = $1 AND part_id = $2",
				uuid.MustParse(storeID), uuid.MustParse(part)).Scan(&quantity); err != nil || quantity != want[i] {
				t.Fatalf("stock %s = %d, want %d: %v", part, quantity, want[i], err)
			}
		}
	}
	assertBalances(14, 16)

	var cancellations sync.WaitGroup
	t.Cleanup(func() {
		cancel()
		cancellations.Wait()
	})
	blocker, err := h.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer blocker.Rollback(context.Background())
	if _, err := blocker.Exec(ctx, "SELECT 1 FROM maintenance_stock WHERE store_id = $1 AND part_id = $2 FOR UPDATE",
		uuid.MustParse(storeID), uuid.MustParse(parts[0])); err != nil {
		t.Fatal(err)
	}
	results := make(chan error, len(orders))
	for i := range orders {
		cancellations.Add(1)
		go func() {
			defer cancellations.Done()
			order, err := service.WorkOrderAction(ctx, orders[i], actor, "cancel", dto.WorkOrderAction{
				Notes: "Confirmed stock returns", Returns: returns[i],
			})
			if err == nil && order.Status != "CANCELLED" {
				err = fmt.Errorf("expected cancelled order, got %s", order.Status)
			}
			results <- err
		}()
	}
	for {
		var waiting int
		if err := h.pool.QueryRow(ctx, `SELECT count(*) FROM pg_stat_activity
			WHERE datname = current_database() AND wait_event_type = 'Lock'
			  AND query LIKE '-- name: LockMaintenanceStock :one%'`).Scan(&waiting); err != nil {
			t.Fatal(err)
		}
		if waiting == len(orders) {
			break
		}
		select {
		case err := <-results:
			t.Fatalf("cancellation finished before the first balance was released: %v", err)
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		case <-time.After(10 * time.Millisecond):
		}
	}
	// Before the fix, the reverse-order cancellation holds this row while waiting for the first.
	if _, err := blocker.Exec(ctx, "SELECT 1 FROM maintenance_stock WHERE store_id = $1 AND part_id = $2 FOR UPDATE NOWAIT",
		uuid.MustParse(storeID), uuid.MustParse(parts[1])); err != nil {
		t.Fatalf("both cancellations must wait before locking the second balance: %v", err)
	}
	if err := blocker.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	for range orders {
		if err := <-results; err != nil {
			t.Fatal(err)
		}
	}
	for i, order := range orders {
		path := "/work-orders/" + order.String()
		assertField(t, call("GET", path, nil, 200), "status", "CANCELLED")
		call("POST", path+"/cancel", dto.WorkOrderAction{Notes: "Repeat", Returns: returns[i]}, 409)
		for _, entry := range returns[i] {
			var count int
			if err := h.pool.QueryRow(ctx, `SELECT count(*) FROM maintenance_stock_changes
				WHERE usage_id = $1 AND reason = 'Work order cancellation return'
				  AND quantity - previous_quantity = 1 AND resulting_usage = 1`, entry.UsageID).Scan(&count); err != nil || count != 1 {
				t.Fatalf("expected exactly one return recorded for %s, got %d: %v", entry.UsageID, count, err)
			}
		}
	}
	assertBalances(17, 18)
}

func maintenanceStatus(h *integrationHarness, token, method, path string, body any) int {
	raw, _ := json.Marshal(body)
	request := httptest.NewRequest(method, path, bytes.NewReader(raw))
	request.Header.Set("Authorization", "Bearer "+token)
	request.Header.Set("Content-Type", "application/json")
	result := httptest.NewRecorder()
	h.router.ServeHTTP(result, request)
	return result.Code
}

func TestMaintenanceCalendarPlanOpensFromDubaiDate(t *testing.T) {
	h := setupIntegrationTest(t)
	disableExternalMaintenanceNotifications(t)
	asset := createAsset(t, h, map[string]any{"name": "Calendar service", "status": "ACTIVE"})
	date := time.Now().UTC().Add(4 * time.Hour).Format(time.DateOnly)
	flow := func(method, path string, body any, want int) map[string]any {
		return maintenanceJSON(t, h, h.adminToken, method, maintenanceAPI+path, body, want)
	}
	plan := flow("POST", "/plans", map[string]any{"asset_id": asset["asset_id"], "title": "Due today",
		"interval_months": 1, "next_due_date": date, "active": true,
	}, 201)
	assertField(t, plan, "next_due_date", date)
	listedPlan := dataArray(t, flow("GET", "/plans?asset_id="+stringField(t, asset, "asset_id"), nil, 200))[0]
	assertField(t, listedPlan, "next_due_date", date)
	orders := dataArray(t, flow("GET", "/work-orders?type=ROUTINE", nil, 200))
	if len(orders) != 1 {
		t.Fatalf("expected one due order, got %d", len(orders))
	}
	assertField(t, orders[0], "due_date", date)
	assertField(t, orders[0], "plan_id", plan["plan_id"])
	flow("POST", "/work-orders/"+stringField(t, orders[0], "work_order_id")+"/complete", map[string]any{"notes": "Inspection complete"}, 200)
	updated := dataArray(t, flow("GET", "/plans", nil, 200))[0]
	next, err := time.Parse(time.DateOnly, stringField(t, updated, "next_due_date"))
	if err != nil || next.Format(time.DateOnly) <= date {
		t.Fatalf("calendar date did not advance: %v (%v)", next, err)
	}
}

func TestMaintenanceStartScannerCatchesExistingDuePlan(t *testing.T) {
	h := setupIntegrationTest(t)
	disableExternalMaintenanceNotifications(t)
	asset := createAsset(t, h, map[string]any{"name": "Startup service fixture", "status": "ACTIVE"})
	assetID := stringField(t, asset, "asset_id")
	if _, err := h.pool.Exec(context.Background(), `
   INSERT INTO maintenance_plans (asset_id, title, interval_hours, next_due_hours, quarantine_when_due)
   VALUES ($1, 'Existing due plan', 100, 0, TRUE)`, assetID); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	service := maintenance.Service{Pool: h.pool}
	service.StartScanner(ctx)
	for {
		var orderCount int
		if err := h.pool.QueryRow(ctx, "SELECT count(*) FROM maintenance_work_orders WHERE asset_id = $1", assetID).Scan(&orderCount); err != nil {
			t.Fatal(err)
		}
		if orderCount != 0 {
			if orderCount != 1 {
				t.Fatalf("startup created %d orders", orderCount)
			}
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if err := service.ScanDue(ctx); err != nil {
		t.Fatal(err)
	}
	rows := maintenanceJSON(t, h, h.adminToken, "GET", maintenanceAPI+"/work-orders?asset_id="+assetID, nil, 200)
	assertField(t, objectField(t, rows, "meta"), "total", 1)
	assertField(t, maintenanceJSON(t, h, h.adminToken, "GET", "/v1/asset/"+assetID, nil, 200), "quarantined", true)
}

func TestMaintenanceReleaseRequiresReviewOfEveryReport(t *testing.T) {
	h := setupIntegrationTest(t)
	staff := createIntegrationUserToken(t, h.pool, "Reporting", "Technician", "reporting@example.test", "staff-password", "USER")
	id := stringField(t, createAsset(t, h, map[string]any{"name": "Red-tag fixture", "status": "ACTIVE"}), "asset_id")
	tagPath := maintenanceAPI + "/quarantine"
	first := maintenanceJSON(t, h, h.adminToken, "POST", tagPath, map[string]any{"asset_id": id, "reason": "Intermittent leak"}, 201)
	second := maintenanceJSON(t, h, staff, "POST", tagPath, map[string]any{"asset_id": id, "reason": "Low pressure"}, 201)
	holdID := stringField(t, first, "quarantine_id")
	assertField(t, second, "quarantine_id", holdID)
	reportsPath := tagPath + "/" + holdID + "/reports"
	raw := performJSONRequest(t, h.router, h.adminToken, "GET", reportsPath, nil, 200)
	var reports []map[string]any
	if err := json.Unmarshal(raw, &reports); err != nil || len(reports) != 2 {
		t.Fatalf("expected two reports, got %s (%v)", raw, err)
	}
	assertField(t, reports[0], "reason", "Intermittent leak")
	assertField(t, reports[1], "reason", "Low pressure")
	assertField(t, reports[1], "reporter_name", "Reporting Technician")
	assertField(t, reports[1], "work_order_id", nil)
	stringField(t, reports[1], "reported_at")
	releasePath := tagPath + "/" + holdID + "/release"
	maintenanceJSON(t, h, h.adminToken, "POST", releasePath, map[string]any{"notes": "Inspected"}, 409)
	conflict := maintenanceJSON(t, h, h.adminToken, "POST", releasePath, map[string]any{"notes": "Inspected", "expected_report_revision": first["report_revision"]}, 409)
	assertField(t, conflict, "error", "Quarantine reports changed. Reopen the hold before releasing equipment.")
	maintenanceJSON(t, h, h.adminToken, "POST", releasePath, map[string]any{"notes": "Inspected both faults", "expected_report_revision": reports[1]["report_revision"]}, 200)
	performJSONRequest(t, h.router, h.adminToken, "GET", reportsPath, nil, 200)
	next := maintenanceJSON(t, h, staff, "POST", tagPath, map[string]any{"asset_id": id, "reason": "New fault"}, 201)
	if stringField(t, next, "quarantine_id") == holdID {
		t.Fatal("a later red tag must open a new hold")
	}
}

func TestMaintenanceReleaseRacingNewBlockingFault(t *testing.T) {
	h := setupIntegrationTest(t)
	asset := createAsset(t, h, map[string]any{"name": "Release fixture", "status": "ACTIVE"})
	id := stringField(t, asset, "asset_id")
	previousHold := maintenanceJSON(t, h, h.adminToken, "POST", maintenanceAPI+"/quarantine", map[string]any{"asset_id": id, "reason": "Workshop test"}, 201)
	releasePath := maintenanceAPI + "/quarantine/" + stringField(t, previousHold, "quarantine_id") + "/release"
	release := make(chan int, 1)
	raise := make(chan int, 1)
	go func() {
		release <- maintenanceStatus(h, h.adminToken, "POST", releasePath, map[string]any{"notes": "Inspection complete", "expected_report_revision": previousHold["report_revision"]})
	}()
	go func() {
		raise <- maintenanceStatus(h, h.adminToken, "POST", maintenanceAPI+"/work-orders", map[string]any{
			"asset_id": id, "title": "New fault", "description": "Persistent leak found", "quarantine": true,
		})
	}()
	if got := <-raise; got != 201 {
		t.Fatalf("raising blocking fault returned %d", got)
	}
	if got := <-release; got != 200 && got != 409 {
		t.Fatalf("concurrent release returned %d", got)
	}
	assertField(t, maintenanceJSON(t, h, h.adminToken, "GET", "/v1/asset/"+id, nil, 200), "quarantined", true)
	active := dataArray(t, maintenanceJSON(t, h, h.adminToken, "GET", maintenanceAPI+"/quarantine?asset_id="+id, nil, 200))
	if len(active) != 1 {
		t.Fatalf("expected one active hold, got %d", len(active))
	}
	assertField(t, active[0], "blocking_orders", 1)
}
