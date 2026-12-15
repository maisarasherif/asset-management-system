package main_test

import (
	"context"
	"net/http"
	"os"
	"testing"

	"github.com/google/uuid"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
)

func TestProjectIdentitySurvivesRenameAndNameReuse(t *testing.T) {
	h := setupIntegrationTest(t)
	suffix := uuid.NewString()
	originalName := "North " + suffix
	newName := "West " + suffix
	projectID := ensureIntegrationProject(t, h, originalName)
	warehouse := createAsset(t, h, map[string]any{"name": "Warehouse " + suffix, "status": "ACTIVE"})
	asset := createAsset(t, h, map[string]any{"name": "Project equipment " + suffix, "status": "ACTIVE", "assigned_project_id": projectID})
	assetID := stringField(t, asset, "asset_id")
	path := "/v1/asset/" + assetID
	admin := func(method, path string, body any, status int) map[string]any {
		return decodeObject(t, performJSONRequest(t, h.router, h.adminToken, method, path, body, status))
	}
	client := func(email, id string) string {
		token := createIntegrationUserToken(t, h.pool, "Project", "Client", email, "project-client-password", "CLIENT")
		user, err := db.New(h.pool).GetUserByEmail(context.Background(), email)
		if err != nil {
			t.Fatal(err)
		}
		admin(http.MethodPost, "/v1/user/"+user.UserID.String()+"/project-access", map[string]any{
			"project_id": id, "status": "ACTIVE",
		}, http.StatusOK)
		return token
	}
	firstClient := client("first-"+suffix+"@example.test", projectID)
	mainCategory := createMainCategory(t, h, "Project identity main category")
	category := createCategory(t, h, mainCategory, "Project identity category")
	component := createComponent(t, h, componentPayload(assetID, category, "Project identity component"))
	testID := createTestType(t, h, "Project identity certificate", 12)
	certificate := createCertificate(t, h, certificatePayload(stringField(t, component, "component_id"), testID, 60))
	certificateID := stringField(t, certificate, "certificate_id")
	storedKey := "project-identity-test/" + suffix + ".pdf"
	if _, err := h.pool.Exec(context.Background(), "UPDATE certificates SET certificate_file = $1 WHERE certificate_id = $2", storedKey, certificateID); err != nil {
		t.Fatal(err)
	}
	clientGet := func(token, route string, status int) map[string]any {
		return decodeObject(t, performJSONRequest(t, h.router, token, http.MethodGet, "/v1/client"+route, nil, status))
	}
	clientGet(firstClient, "/asset/"+assetID, http.StatusOK)
	admin(http.MethodPut, "/v1/project/"+projectID, map[string]any{"project_name": newName, "status": "ACTIVE"}, http.StatusOK)
	reusedID := ensureIntegrationProject(t, h, originalName)
	secondClient := client("second-"+suffix+"@example.test", reusedID)

	assertField(t, objectField(t, clientGet(firstClient, "/asset/"+assetID, http.StatusOK), "asset"), "assigned_project", newName)
	assertField(t, objectField(t, clientGet(firstClient, "/assets", http.StatusOK), "meta"), "total", 1)
	assertField(t, objectField(t, clientGet(secondClient, "/assets", http.StatusOK), "meta"), "total", 0)
	for _, route := range []string{"/asset/" + assetID, "/asset/" + assetID + "/certificate-summary", "/asset/" + assetID + "/certificates", "/certificate/" + certificateID + "/file"} {
		clientGet(secondClient, route, http.StatusNotFound)
	}
	clientGet(firstClient, "/asset/"+stringField(t, warehouse, "asset_id"), http.StatusNotFound)
	assertField(t, clientGet(firstClient, "/asset/"+assetID+"/certificate-summary", http.StatusOK), "certificate_count", 1)
	queries := db.New(h.pool)
	reader, err := queries.GetUserByEmail(context.Background(), "first-"+suffix+"@example.test")
	if err != nil {
		t.Fatal(err)
	}
	key, err := queries.GetClientCertificateFileForUser(context.Background(), db.GetClientCertificateFileForUserParams{
		CertificateID: uuid.MustParse(certificateID), UserID: reader.UserID,
	})
	if err != nil || key != storedKey {
		t.Fatalf("original project file lookup failed: %v", err)
	}
	admin(http.MethodPut, "/v1/project/"+projectID, map[string]any{"project_name": newName, "status": "ARCHIVED"}, http.StatusOK)
	clientGet(firstClient, "/asset/"+assetID, http.StatusNotFound)
	assertField(t, admin(http.MethodGet, path, nil, http.StatusOK), "assigned_project_id", projectID)
	admin(http.MethodPut, "/v1/project/"+projectID, map[string]any{"project_name": newName, "status": "ACTIVE"}, http.StatusOK)

	admin(http.MethodPatch, path, map[string]any{"assigned_project": originalName, "location": "Unapplied edit"}, http.StatusConflict)
	admin(http.MethodPatch, path, map[string]any{"assigned_project": newName, "location": "Preserved assignment"}, http.StatusOK)
	assertField(t, admin(http.MethodGet, path, nil, http.StatusOK), "assigned_project_id", projectID)
	admin(http.MethodPatch, path, map[string]any{"assigned_project_id": reusedID, "expected_assigned_project_id": projectID}, http.StatusOK)
	admin(http.MethodPatch, path, map[string]any{"assigned_project_id": "", "expected_assigned_project_id": projectID}, http.StatusConflict)
	assertField(t, admin(http.MethodGet, path, nil, http.StatusOK), "assigned_project_id", reusedID)
	admin(http.MethodPatch, path, map[string]any{"assigned_project_id": "", "expected_assigned_project_id": reusedID}, http.StatusOK)
	assertField(t, admin(http.MethodGet, path, nil, http.StatusOK), "assigned_project_id", nil)
	clientGet(secondClient, "/asset/"+assetID, http.StatusNotFound)
}

func TestProjectIdentityUpgradeKeepsUncertainAssignmentsUnlinked(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx := context.Background()
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)

	exec := func(statement string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(ctx, statement, args...); err != nil {
			t.Fatal(err)
		}
	}
	migration := func(direction string) {
		t.Helper()
		sql, err := os.ReadFile("db/migrations/000068_equipment_project_identity." + direction + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		exec(string(sql))
	}
	suffix := uuid.NewString()
	confirmedLabel, uncertainLabel := "Established "+suffix, "Recently reused "+suffix
	migration("down")
	exec("INSERT INTO projects (project_name, status, created_at) VALUES ($1, 'ARCHIVED', '2025-01-01'), ($2, 'ACTIVE', '2025-03-01')", confirmedLabel, uncertainLabel)
	exec(`INSERT INTO assets (display_id, name, status, assigned_project, created_at)
		VALUES ('AS-10001', 'Confirmed', 'ACTIVE', $1, '2025-02-01'),
		       ('AS-10002', 'Review', 'ACTIVE', $2, '2025-02-01'),
		       ('AS-10003', 'Warehouse', 'ACTIVE', '', '2025-02-01')`, confirmedLabel, uncertainLabel)
	migration("up")

	for _, tc := range []struct {
		name, label string
		linked      bool
	}{{"Confirmed", confirmedLabel, true}, {"Review", uncertainLabel, false}, {"Warehouse", "", false}} {
		var label string
		var linked bool
		err := tx.QueryRow(ctx, "SELECT assigned_project, assigned_project_id IS NOT NULL FROM assets WHERE name = $1", tc.name).Scan(&label, &linked)
		if err != nil || label != tc.label || linked != tc.linked {
			t.Fatalf("%s: label %q and linked %t, want %q and %t (%v)", tc.name, label, linked, tc.label, tc.linked, err)
		}
	}
}

func TestProjectIdentityCopiesTemplateAndWholeEquipmentAssignments(t *testing.T) {
	h := setupIntegrationTest(t)
	suffix := uuid.NewString()
	label := "Equipment project " + suffix
	projectID := ensureIntegrationProject(t, h, label)
	mainCategory := createMainCategory(t, h, "Template project main category")
	category := createCategory(t, h, mainCategory, "Template project category")
	testID := createTestType(t, h, "Template project certificate", 12)
	templateID := createTemplate(t, h, "Assigned component template")
	defaultComponent := templateComponentPayload(category, "Assigned component", []string{testID})
	defaultComponent["assigned_project_id"] = projectID
	performJSONRequest(t, h.router, h.adminToken, http.MethodPut, "/v1/template/"+templateID+"/configuration",
		map[string]any{"components": []map[string]any{defaultComponent}}, http.StatusOK)
	renamed := label + " renamed"
	performJSONRequest(t, h.router, h.adminToken, http.MethodPut, "/v1/project/"+projectID, map[string]any{
		"project_name": renamed, "status": "ACTIVE",
	}, http.StatusOK)
	asset := createAsset(t, h, map[string]any{"name": "Template equipment", "status": "ACTIVE", "template_id": templateID})
	assertField(t, asset, "assigned_project_id", nil)
	components := func(id string) []map[string]any {
		return dataArray(t, decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodGet,
			"/v1/components/asset/"+id, nil, http.StatusOK)))
	}
	templateComponents := components(stringField(t, asset, "asset_id"))
	if len(templateComponents) != 1 {
		t.Fatalf("expected 1 component from template, got %d", len(templateComponents))
	}
	assertField(t, templateComponents[0], "assigned_project_id", projectID)
	assertField(t, templateComponents[0], "assigned_project", renamed)

	equipmentTypeID := createEquipmentType(t, h, "Standalone project type", 1)
	equipment := createAsset(t, h, map[string]any{
		"name": "Standalone equipment", "status": "ACTIVE", "asset_kind": "SINGLE_EQUIPMENT", "assigned_project_id": projectID,
		"single_equipment": map[string]any{"equipment_type_id": equipmentTypeID, "test_type_ids": []string{testID}},
	})
	equipmentID := stringField(t, equipment, "asset_id")
	self := components(equipmentID)
	if len(self) != 1 {
		t.Fatalf("expected 1 whole-equipment component, got %d", len(self))
	}
	assertField(t, self[0], "assigned_project_id", projectID)
	performJSONRequest(t, h.router, h.adminToken, http.MethodPatch, "/v1/asset/"+equipmentID, map[string]any{
		"assigned_project_id": "", "expected_assigned_project_id": projectID,
	}, http.StatusOK)
	assertField(t, components(equipmentID)[0], "assigned_project_id", nil)
}
