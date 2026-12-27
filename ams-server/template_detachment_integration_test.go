package main_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"reflect"
	"strings"
	"testing"

	"github.com/google/uuid"
	issuance "github.com/maisarasherif/asset-management-system/ams-server/certificateissuance"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
)

func TestTemplateSpinUpRejectsIncompleteLegacyCatalogPlacement(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx := context.Background()
	validParent := createMainCategoryWithSortOrder(t, h, "Valid parent", 1)
	originalParent := createMainCategoryWithSortOrder(t, h, "Original parent", 2)
	unmappedParent := createMainCategoryWithSortOrder(t, h, "Unmapped parent", 3)
	validCategory := createCategory(t, h, validParent, "Valid category")
	legacyCategory := createCategory(t, h, originalParent, "Legacy category")
	testID := createTestType(t, h, "Legacy inspection", 12)
	templateID := createTemplate(t, h, "Legacy catalog template")
	configPath := "/v1/template/" + templateID + "/configuration"
	performJSONRequest(t, h.router, h.adminToken, http.MethodPut, configPath, map[string]any{
		"version": 1,
		"components": []map[string]any{
			templateComponentPayload(validCategory, "Valid part", []string{testID}),
			templateComponentPayload(legacyCategory, "Legacy part", []string{testID}),
		},
	}, http.StatusOK)
	create := func(name string) map[string]any {
		return map[string]any{"name": name, "status": "ACTIVE", "template_id": templateID}
	}
	existing := createAsset(t, h, create("Existing complete asset"))
	queries := db.New(h.pool)
	existingID := uuid.MustParse(stringField(t, existing, "asset_id"))
	existingSheet, err := queries.GetAssetComponentCertificateSheetRows(ctx, existingID)
	if err != nil || len(existingSheet) != 2 {
		t.Fatalf("expected two copied tests before upgrade, got %+v: %v", existingSheet, err)
	}

	tx, err := h.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	migrate := func(file string) {
		t.Helper()
		body, err := os.ReadFile("db/migrations/" + file)
		if err != nil {
			t.Fatal(err)
		}
		exec(string(body))
	}
	migrate("000080_verify_template_spinup.down.sql")
	migrate("000078_catalog_parent.down.sql")
	exec("DELETE FROM catalog_scope_main_categories WHERE main_category_id = $1", unmappedParent)
	exec("UPDATE catalog_scope_categories SET main_category_id = $1 WHERE category_id = $2", unmappedParent, legacyCategory)
	migrate("000078_catalog_parent.up.sql")
	migrate("000080_verify_template_spinup.up.sql")
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}

	config := decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodGet, configPath+"?include_version=true", nil, http.StatusOK))
	members, ok := config["components"].([]any)
	if !ok || len(members) != 2 {
		t.Fatalf("configuration omitted stored members: %+v", config)
	}
	legacy := objectField(t, map[string]any{"part": members[1]}, "part")
	assertField(t, legacy, "name", "Legacy part")
	if tests, ok := legacy["tests"].([]any); !ok || len(tests) != 1 {
		t.Fatalf("configuration omitted the legacy part's test: %+v", legacy)
	}
	badName := "Rejected partial asset"
	rejected := decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodPost, "/v1/asset", create(badName), http.StatusConflict))
	if !strings.Contains(stringField(t, rejected, "error"), stringField(t, legacy, "display_id")) {
		t.Fatalf("conflict did not identify the legacy component: %+v", rejected)
	}
	var assets int
	if err := h.pool.QueryRow(ctx, "SELECT count(*) FROM assets WHERE template_id = $1", templateID).Scan(&assets); err != nil || assets != 1 {
		t.Fatalf("partial spin-up must leave only the original asset, got %d: %v", assets, err)
	}
	if _, err := h.pool.Exec(ctx, "UPDATE catalog_scope_categories SET main_category_id = $1 WHERE category_id = $2", originalParent, legacyCategory); err != nil {
		t.Fatal(err)
	}
	repaired := createAsset(t, h, create(badName))
	repairedID := uuid.MustParse(stringField(t, repaired, "asset_id"))
	if rows, err := queries.GetAssetComponentCertificateSheetRows(ctx, repairedID); err != nil || len(rows) != 2 {
		t.Fatalf("expected both tests to copy after repair, got %+v: %v", rows, err)
	}
	if rows, err := queries.GetAssetComponentCertificateSheetRows(ctx, existingID); err != nil || !reflect.DeepEqual(rows, existingSheet) {
		t.Fatalf("existing asset changed during rejection or repair: %+v, %v", rows, err)
	}
}

func TestTemplateDetachmentKeepsExistingAssetAndRenewal(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx := context.Background()
	queries := db.New(h.pool)
	category := createCategory(t, h, createMainCategory(t, h, "Detachment"), "Equipment")
	first := createTestType(t, h, "Z load test", 12)
	second := createTestType(t, h, "A visual test", 12)
	requirement := signingCategory(t, h, "DETACHED", true)
	signer := signingPerson(t, h, "Detachment examiner", requirement, true)
	templateID := createTemplate(t, h, "Detachment template")
	config := "/v1/template/" + templateID + "/configuration"
	tests := []map[string]any{
		{"test_id": first, "competency_category_ids": []string{requirement.String()}},
		{"test_id": second},
	}
	component := templateComponentPayloadWithTestRules(category, "Original component", tests)
	save := func(version int) {
		t.Helper()
		performJSONRequest(t, h.router, h.adminToken, http.MethodPut, config, map[string]any{
			"version": version, "components": []map[string]any{component},
		}, http.StatusOK)
	}
	save(1)
	makeAsset := func(name string) uuid.UUID {
		t.Helper()
		asset := createAsset(t, h, map[string]any{"name": name, "status": "ACTIVE", "template_id": templateID})
		return uuid.MustParse(stringField(t, asset, "asset_id"))
	}
	originalAsset := makeAsset("Original asset")
	sheet := func(asset uuid.UUID) []db.GetAssetComponentCertificateSheetRowsRow {
		t.Helper()
		rows, err := queries.GetAssetComponentCertificateSheetRows(ctx, asset)
		if err != nil {
			t.Fatal(err)
		}
		return rows
	}
	originalSheet := sheet(originalAsset)
	if len(originalSheet) != 2 || originalSheet[0].TestType != "Z load test" || originalSheet[1].TestType != "A visual test" {
		t.Fatalf("expected original test order, got %+v", originalSheet)
	}
	list := decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodGet,
		"/v1/certificates/component/"+originalSheet[0].ComponentID.String(), nil, http.StatusOK))
	cert := uuid.MustParse(stringField(t, findByStringField(t, dataArray(t, list), "test_id", first), "certificate_id"))
	readCertificate := func() map[string]any {
		t.Helper()
		return decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodGet,
			"/v1/certificate/"+cert.String(), nil, http.StatusOK))
	}
	assertField(t, readCertificate(), "competency_category_ids", []any{requirement.String()})

	actor := signingActor(t, h)
	manager := issuance.SignerManagement{Pool: h.pool, Store: &signingMemoryStore{objects: map[string][]byte{}}}
	if _, err := manager.ReplacePersonSignature(ctx, actor, signer, bytes.NewReader(signingImage(t, false))); err != nil {
		t.Fatal(err)
	}
	documents := &issuanceMemoryDocuments{objects: map[string][]byte{}, uncertainPut: true}
	service := issuance.Issuances{Pool: h.pool, Documents: documents, Previews: issuance.Previews{
		Management: manager, Secret: []byte(os.Getenv("SECRET_KEY")), Renderer: previewControlledRenderer{},
	}}
	preview, err := service.Previews.Prepare(ctx, actor, cert, issuance.PreviewInput{
		SignerID: &signer, IssueDate: "2026-10-04", Remarks: "Reviewed load test", Measurements: "10 tonnes",
	})
	if err != nil {
		t.Fatal(err)
	}
	failed, err := service.Approve(ctx, actor, cert, preview.Token)
	if !errors.Is(err, issuance.ErrIssuanceFailed) || failed.State != "FAILED" {
		t.Fatalf("expected retryable failed issuance, got %s and %v", failed.State, err)
	}
	original, err := queries.GetCertificateByID(ctx, cert)
	if err != nil {
		t.Fatal(err)
	}
	originalCertificate, err := json.Marshal(original)
	if err != nil {
		t.Fatal(err)
	}

	saved := decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodGet, config+"?include_version=true", nil, http.StatusOK))
	component["template_component_id"] = saved["components"].([]any)[0].(map[string]any)["template_component_id"]
	component["description"] = "Description corrected"
	save(2)
	assertCertificateUnchanged(t, h, cert, originalCertificate)
	component["name"] = "Revised component"
	component["tests"] = tests[1:]
	save(3)
	newSheet := sheet(makeAsset("New asset"))
	if len(newSheet) != 1 || newSheet[0].ComponentName != "Revised component" || newSheet[0].TestType != "A visual test" {
		t.Fatalf("new asset did not use the revised template: %+v", newSheet)
	}

	performJSONRequest(t, h.router, h.adminToken, http.MethodDelete, "/v1/template/"+templateID, nil, http.StatusOK)
	if got := sheet(originalAsset); !reflect.DeepEqual(got, originalSheet) {
		t.Fatalf("original asset sheet changed after the template was edited and deleted: %+v", got)
	}
	assertCertificateUnchanged(t, h, cert, originalCertificate)
	assertField(t, readCertificate(), "competency_category_ids", []any{requirement.String()})
	documents.uncertainPut = false
	completed, err := service.Retry(ctx, actor, cert, failed.ID, nil)
	if err != nil || completed.State != "COMPLETED" {
		t.Fatalf("existing approval could not be retried: %s, %v", completed.State, err)
	}
}

func TestTemplateDetachmentMigrationPreservesExistingPositionsAndRevision(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx := context.Background()
	category := createCategory(t, h, createMainCategory(t, h, "Legacy template"), "Equipment")
	testID := createTestType(t, h, "Legacy test", 12)
	templateID := createConfiguredTemplate(t, h, category, "Legacy template", "Legacy part", []string{testID})
	asset := createAsset(t, h, map[string]any{"name": "Legacy asset", "status": "ACTIVE", "template_id": templateID})
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	migrate := func(direction string) {
		t.Helper()
		sql, err := os.ReadFile("db/migrations/000076_detach_assets_from_templates." + direction + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		body := strings.TrimSuffix(strings.TrimPrefix(strings.TrimSpace(string(sql)), "BEGIN;"), "COMMIT;")
		if _, err := tx.Exec(ctx, body); err != nil {
			t.Fatal(err)
		}
	}
	migrate("down")
	assetID := stringField(t, asset, "asset_id")
	var certID uuid.UUID
	var version int64
	if err := tx.QueryRow(ctx, `SELECT cert.certificate_id, cert.renewal_version
		FROM certificates cert JOIN components c USING (component_id)
		WHERE c.asset_id = $1`, assetID).Scan(&certID, &version); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "UPDATE template_components SET position = 17 WHERE template_id = $1", templateID); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `UPDATE template_component_tests SET position = 23
		WHERE template_component_id IN (SELECT template_component_id FROM template_components WHERE template_id = $1)`, templateID); err != nil {
		t.Fatal(err)
	}
	migrate("up")
	if _, err := tx.Exec(ctx, "DELETE FROM asset_templates WHERE template_id = $1", templateID); err != nil {
		t.Fatal(err)
	}
	var componentPosition, testPosition int
	var upgradedVersion int64
	if err := tx.QueryRow(ctx, `SELECT cp.position, ctp.position, cert.renewal_version
		FROM certificates cert
		JOIN asset_certificate_template_positions ctp USING (certificate_id)
		JOIN asset_component_template_positions cp USING (component_id)
		WHERE cert.certificate_id = $1`, certID).Scan(&componentPosition, &testPosition, &upgradedVersion); err != nil {
		t.Fatal(err)
	}
	if componentPosition != 17 || testPosition != 23 || upgradedVersion != version {
		t.Fatalf("upgrade changed local order or renewal version: got %d, %d, %d", componentPosition, testPosition, upgradedVersion)
	}
}
