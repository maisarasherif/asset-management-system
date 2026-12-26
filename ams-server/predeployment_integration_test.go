package main_test

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/maisarasherif/asset-management-system/ams-server/utils"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"github.com/riverqueue/river/rivermigrate"
)

func TestPredeploymentUpgrade77And78(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx := context.Background()
	typ := createEquipmentType(t, h, "Guarded type", 300)
	asset := createAsset(t, h, map[string]any{"name": "Test system", "equipment_type_id": typ, "status": "ACTIVE"})
	id := asset["asset_id"]
	main := createMainCategory(t, h, "Original parent")
	category := createCategory(t, h, main, "Guarded category")
	other := createMainCategoryWithSortOrder(t, h, "Other parent", 2)
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	run := func(sql string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	migrate := func(name string) {
		t.Helper()
		body, err := os.ReadFile("db/migrations/0000" + name + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		run(string(body))
	}
	migrate("78_catalog_parent.down")
	migrate("77_protect_equipment_types.down")
	run("UPDATE assets SET equipment_type_id=$1 WHERE asset_id=$2", typ, id)
	run("DELETE FROM catalog_scope_main_categories WHERE main_category_id=$1", other)
	run("UPDATE catalog_scope_categories SET main_category_id=$1 WHERE category_id=$2", other, category)
	migrate("77_protect_equipment_types.up")
	migrate("78_catalog_parent.up")
	// Simulate a legacy row committed before staff edit its description.
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	tx, err = h.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	run("UPDATE catalog_scope_categories SET description='kept' WHERE category_id=$1", category)
	var kept bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM catalog_scope_categories WHERE category_id=$1 AND main_category_id=$2 AND description='kept') AND EXISTS(SELECT FROM assets WHERE asset_id=$3 AND equipment_type_id=$4)", category, other, id, typ).Scan(&kept); err != nil || !kept {
		t.Fatalf("upgrade lost a link: %v", err)
	}
	blocked := func(sql string, args ...any) {
		t.Helper()
		run("SAVEPOINT probe")
		_, err := tx.Exec(ctx, sql, args...)
		var fk *pgconn.PgError
		if !errors.As(err, &fk) || (fk.Code != "23503" && fk.Code != "23001") {
			t.Fatalf("expected foreign key error: %v", err)
		}
		run("ROLLBACK TO probe")
	}
	blocked("DELETE FROM equipment_types WHERE equipment_type_id=$1", typ)
	run("UPDATE catalog_scope_categories SET main_category_id=$1 WHERE category_id=$2", main, category)
	blocked("UPDATE catalog_scope_categories SET main_category_id=$1 WHERE category_id=$2", other, category)
	if err := tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	performJSONRequest(t, h.router, h.adminToken, "DELETE", "/v1/equipment-type/"+typ, nil, 409)
}

func TestPredeploymentComponentConflict(t *testing.T) {
	h := setupIntegrationTest(t)
	id, _ := createComponentFixture(t, h, "Valve")
	path := "/v1/component/" + id
	get := func() map[string]any {
		return decodeObject(t, performJSONRequest(t, h.router, h.adminToken, "GET", path, nil, 200))
	}
	stamp := get()["updated_at"]
	performJSONRequest(t, h.router, h.adminToken, "PATCH", path, map[string]any{"location": "Missing version"}, 400)
	performJSONRequest(t, h.router, h.adminToken, "PATCH", path, map[string]any{"updated_at": stamp, "serial_number": "ABC"}, 200)
	performJSONRequest(t, h.router, h.adminToken, "PATCH", path, map[string]any{"updated_at": stamp, "location": "lost"}, 409)
	performJSONRequest(t, h.router, h.adminToken, "PATCH", path, map[string]any{"updated_at": get()["updated_at"], "location": "Workshop"}, 200)
	assertField(t, get(), "serial_number", "ABC")
}

func TestPredeploymentArchivedSubjects(t *testing.T) {
	h := setupIntegrationTest(t)
	for _, tt := range []struct {
		path, id string
		body     map[string]any
	}{
		{"persons", "person_id", map[string]any{"person_code": "H4", "full_name": "Test Person", "department": "HR & Administration", "role_title": "Coordinator"}},
		{"vehicles", "vehicle_id", map[string]any{"plate_number": "H4", "make": "Toyota", "model": "Hiace", "vehicle_year": 2024}},
		{"companies", "company_id", map[string]any{"company_code": "H4", "company_name": "Test company", "company_kind": "LEGAL_ENTITY", "location": "Dubai"}},
	} {
		path := "/v1/hr-admin/" + tt.path
		created := decodeObject(t, performJSONRequest(t, h.router, h.adminToken, "POST", path, tt.body, 201))
		path += "/" + stringField(t, created, tt.id)
		performJSONRequest(t, h.router, h.adminToken, "PUT", path, tt.body, 400)
		tt.body["updated_at"] = created["updated_at"]
		performJSONRequest(t, h.router, h.adminToken, "PUT", path, tt.body, 200)
		conflict := decodeObject(t, performJSONRequest(t, h.router, h.adminToken, "PUT", path, tt.body, 409))
		assertField(t, conflict, "code", "STALE_EDIT")
		assertField(t, conflict, "error", "This record has changed. Reopen it and try again.")
		performJSONRequest(t, h.router, h.adminToken, "PATCH", path+"/archive", map[string]any{"archive_reason": "No longer in service"}, 200)
		result := decodeObject(t, performJSONRequest(t, h.router, h.adminToken, "PUT", path, tt.body, 409))
		if result["error"] == "This record has changed. Reopen it and try again." {
			t.Fatal("archived record was treated as editable")
		}
	}
}

func TestPredeploymentInactiveRequirement(t *testing.T) {
	h := setupIntegrationTest(t)
	cat := createCategory(t, h, createMainCategory(t, h, "Hydraulics"), "Pump")
	test := createTestType(t, h, "Inspection", 12)
	template := createTemplate(t, h, "Inspection template")
	path := "/v1/template/" + template + "/configuration"
	signer := signingCategory(t, h, "T4", true)
	entry := func(name string) map[string]any {
		return templateComponentPayloadWithTestRules(cat, name, []map[string]any{{"test_id": test, "competency_category_ids": []string{signer.String()}}})
	}
	save := func(version, code int, entries ...map[string]any) {
		t.Helper()
		performJSONRequest(t, h.router, h.adminToken, "PUT", path, map[string]any{"version": version, "components": entries}, code)
	}
	save(1, 200, entry("First"), entry("Second"))
	if _, err := h.pool.Exec(context.Background(), "UPDATE competency_categories SET active=false WHERE competency_category_id=$1", signer); err != nil {
		t.Fatal(err)
	}
	read := func() []map[string]any {
		return decodeArray(t, performJSONRequest(t, h.router, h.adminToken, "GET", path, nil, 200))
	}
	old := read()
	first, second := entry("Edited"), entry("Second")
	first["template_component_id"] = old[0]["template_component_id"]
	second["template_component_id"] = old[1]["template_component_id"]
	save(2, 200, first, second)
	save(3, 400, first, second, entry("New"))
	for _, c := range read() {
		test := c["tests"].([]any)[0].(map[string]any)
		assertField(t, test["allowed_competency_categories"].([]any)[0].(map[string]any), "active", false)
	}
	first["tests"] = []map[string]any{{"test_id": test, "competency_category_ids": []string{}}}
	save(3, 409, first, second)
	first["tests"].([]map[string]any)[0]["removed_inactive_ids"] = []string{signer.String()}
	save(3, 200, first, second)
}

func TestPredeploymentExpiryAndScheduler(t *testing.T) {
	h := setupIntegrationTest(t)
	t.Setenv("ALERT_RECIPIENT_EMAIL", "")
	t.Setenv("CLICKUP_API_TOKEN", "")
	component, test := createComponentFixture(t, h, "Expiring today")
	cert := createCertificate(t, h, certificatePayload(component, test, 60))
	today := utils.DubaiDocumentDate(time.Now())
	if _, err := h.pool.Exec(context.Background(), "UPDATE certificates SET status='VALID', expiry_date=$1::text::date::timestamp AT TIME ZONE 'UTC' WHERE certificate_id=$2", today, cert["certificate_id"]); err != nil {
		t.Fatal(err)
	}
	list := decodeArray(t, performJSONRequest(t, h.router, h.adminToken, "GET", "/v1/certificates/expiring", nil, 200))
	if len(list) != 1 {
		t.Fatalf("expected today's certificate, got %d", len(list))
	}
	assertField(t, list[0], "status", "EXPIRING_SOON")
	scan := func() map[string]any {
		return decodeObject(t, performJSONRequest(t, h.router, h.adminToken, "POST", "/v1/scheduler/run", nil, 200))
	}
	run := scan()
	assertField(t, run, "message", "Completed with errors")
	assertField(t, objectField(t, run, "summary"), "failed", 1)
	assertField(t, objectField(t, run, "summary"), "queued", 0)
	assertField(t, objectField(t, scan(), "summary"), "skipped", 1)
}

func TestPredeploymentSchedulerCommittedJobs(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx := context.Background()
	t.Setenv("ALERT_RECIPIENT_EMAIL", "scheduler-preflight@example.test")
	t.Setenv("CLICKUP_API_TOKEN", "")
	t.Setenv("EXPIRY_ALERT_DAYS", "30")
	driver := riverpgxv5.New(h.pool)
	migrator, err := rivermigrate.New(driver, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := migrator.Migrate(ctx, rivermigrate.DirectionUp, nil); err != nil {
		t.Fatal(err)
	}
	client, err := river.NewClient(driver, &river.Config{})
	if err != nil {
		t.Fatal(err)
	}
	component, test := createComponentFixture(t, h, "Scheduler probe")
	createCertificate(t, h, certificatePayload(component, test, 7))
	count := func() int {
		var n int
		if err := h.pool.QueryRow(ctx, "SELECT count(*) FROM river_job WHERE args->>'to_address'=$1", os.Getenv("ALERT_RECIPIENT_EMAIL")).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	initial := count()
	// Force an insert error after claiming the delivery. The claim must roll back too.
	const remove = "ALTER TABLE river_job DROP CONSTRAINT IF EXISTS preflight_reject"
	if _, err := h.pool.Exec(ctx, `ALTER TABLE river_job ADD CONSTRAINT preflight_reject CHECK (args->>'to_address' <> 'scheduler-preflight@example.test') NOT VALID`); err != nil {
		t.Fatal(err)
	}
	defer h.pool.Exec(ctx, remove)
	scan := func() utils.ScanResult {
		result, err := utils.RunExpiryCheck(ctx, h.pool, client)
		if err != nil {
			t.Fatal(err)
		}
		return result
	}
	if s := scan(); s.Failed != 1 || s.Queued != 0 || count() != initial {
		t.Fatalf("insert failure: %+v", s)
	}
	if _, err := h.pool.Exec(ctx, remove); err != nil {
		t.Fatal(err)
	}
	if s := scan(); s.Queued != 1 || s.Failed != 0 || count() != initial+1 {
		t.Fatalf("retry: %+v", s)
	}
	if s := scan(); s.Skipped != 1 || s.Queued != 0 || count() != initial+1 {
		t.Fatalf("duplicate: %+v", s)
	}
	stopped, cancel := context.WithCancel(ctx)
	cancel()
	if s, _ := utils.RunExpiryCheck(stopped, h.pool, client); !s.Incomplete || s.Queued != 0 || count() != initial+1 {
		t.Fatalf("cancelled: %+v", s)
	}
}
