package main_test

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/utils"
)

func projectStamp(t *testing.T, h *integrationHarness, id string) string {
	t.Helper()
	row, err := db.New(h.pool).GetProjectByID(context.Background(), uuid.MustParse(id))
	if err != nil {
		t.Fatal(err)
	}
	return row.UpdatedAt.Format(time.RFC3339Nano)
}

func TestProjectIdentityRejectsBlankProjectNames(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx := context.Background()
	projectID := ensureIntegrationProject(t, h, "Named project")
	path := "/v1/project/" + projectID

	for _, name := range []string{"", "  ", "\t\r\n", "\u00a0\u2003\u3000"} {
		input := map[string]string{"project_name": name, "status": "ACTIVE"}
		created := decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodPost, "/v1/project", input, http.StatusBadRequest))
		assertField(t, created, "error", "Enter a project name.")
		renamed := decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodPut, path, input, http.StatusBadRequest))
		assertField(t, renamed, "error", "Enter a project name.")
		for _, write := range []struct {
			statement string
			args      []any
		}{
			{"INSERT INTO projects (project_name) VALUES ($1)", []any{name}},
			{"UPDATE projects SET project_name = $1 WHERE project_id = $2", []any{name, uuid.MustParse(projectID)}},
		} {
			_, err := h.pool.Exec(ctx, write.statement, write.args...)
			var constraint *pgconn.PgError
			if !errors.As(err, &constraint) || constraint.Code != "23514" || constraint.ConstraintName != "projects_name_not_blank" {
				t.Fatalf("expected blank name %q to hit the project constraint, got %v", name, err)
			}
		}
	}

	project, err := db.New(h.pool).GetProjectByID(ctx, uuid.MustParse(projectID))
	if err != nil || project.ProjectName != "Named project" {
		t.Fatalf("rejected names changed the project: %q, %v", project.ProjectName, err)
	}
	input := map[string]string{"project_name": "\u00a0\tNew project  \n", "status": "ACTIVE"}
	created := decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodPost, "/v1/project", input, http.StatusCreated))
	assertField(t, created, "project_name", "New project")
	input["updated_at"] = projectStamp(t, h, projectID)
	input["project_name"] = "\tRenamed project\u3000"
	performJSONRequest(t, h.router, h.adminToken, http.MethodPut, path, input, http.StatusOK)
	project, err = db.New(h.pool).GetProjectByID(ctx, uuid.MustParse(projectID))
	if err != nil || project.ProjectName != "Renamed project" {
		t.Fatalf("rename did not save a trimmed name: %q, %v", project.ProjectName, err)
	}
}

func TestProjectIdentityBlankNameUpgradePreservesLegacyProject(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx := context.Background()
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)

	migrate := func(direction string) {
		t.Helper()
		sql, err := os.ReadFile("db/migrations/000070_project_name_not_blank." + direction + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := tx.Exec(ctx, string(sql)); err != nil {
			t.Fatal(err)
		}
	}
	migrate("down")
	var projectID uuid.UUID
	if err := tx.QueryRow(ctx, "INSERT INTO projects (project_name) VALUES ('  ') RETURNING project_id").Scan(&projectID); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "INSERT INTO assets (display_id, name, status, assigned_project_id) VALUES ('AS-89000', 'Legacy project equipment', 'ACTIVE', $1)", projectID); err != nil {
		t.Fatal(err)
	}
	migrate("up")

	var name string
	if err := tx.QueryRow(ctx, `SELECT p.project_name FROM projects p
		JOIN assets a ON a.assigned_project_id = p.project_id
		WHERE p.project_id = $1 AND a.display_id = 'AS-89000'`, projectID).Scan(&name); err != nil || name != "  " {
		t.Fatalf("migration changed the legacy name or assignment: %q, %v", name, err)
	}
	if _, err := tx.Exec(ctx, "UPDATE projects SET project_name = 'Reviewed name' WHERE project_id = $1", projectID); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "ALTER TABLE projects VALIDATE CONSTRAINT projects_name_not_blank"); err != nil {
		t.Fatal(err)
	}
}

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
	clientAssetPath := "/asset/" + assetID
	clientFilePath := "/certificate/" + certificateID + "/file"
	facetRoutes := []string{"/components", "/component-categories", "/certificate-types"}
	assertHidden := func(token string) {
		t.Helper()
		for _, route := range []string{clientAssetPath, clientAssetPath + "/certificate-summary", clientAssetPath + "/certificates", clientFilePath} {
			clientGet(token, route, http.StatusNotFound)
		}
		for _, route := range facetRoutes {
			page := clientGet(token, clientAssetPath+route+"?limit=1&page=1", http.StatusOK)
			assertField(t, objectField(t, page, "meta"), "total", 0)
			if rows := dataArray(t, page); len(rows) != 0 {
				t.Fatalf("hidden projection %q returned rows: %v", route, rows)
			}
		}
	}
	clientGet(firstClient, "/asset/"+assetID, http.StatusOK)
	admin(http.MethodPut, "/v1/project/"+projectID, map[string]any{"updated_at": projectStamp(t, h, projectID), "project_name": newName, "status": "ACTIVE"}, http.StatusOK)
	projectSearch := admin(http.MethodGet, "/v1/projects/search?page=1&limit=20&search="+suffix, nil, http.StatusOK)
	if paginatedCount(t, projectSearch) != 1 {
		t.Fatalf("expected one matching renamed project: %v", projectSearch)
	}
	assertField(t, dataArray(t, projectSearch)[0], "project_id", projectID)
	assertField(t, dataArray(t, projectSearch)[0], "project_name", newName)
	reusedID := ensureIntegrationProject(t, h, originalName)
	secondClient := client("second-"+suffix+"@example.test", reusedID)

	assertField(t, objectField(t, clientGet(firstClient, "/asset/"+assetID, http.StatusOK), "asset"), "assigned_project", newName)
	assertField(t, objectField(t, clientGet(firstClient, "/assets", http.StatusOK), "meta"), "total", 1)
	assertField(t, objectField(t, clientGet(secondClient, "/assets", http.StatusOK), "meta"), "total", 0)
	assertHidden(secondClient)
	secondAsset := createAsset(t, h, map[string]any{"name": "Other client equipment " + suffix, "status": "ACTIVE", "assigned_project_id": reusedID})
	secondAssetID := stringField(t, secondAsset, "asset_id")
	clientGet(firstClient, "/asset/"+secondAssetID, http.StatusNotFound)
	secondList := clientGet(secondClient, "/assets?limit=1&page=1", http.StatusOK)
	assertField(t, objectField(t, secondList, "meta"), "total", 1)
	assertField(t, dataArray(t, secondList)[0], "asset_id", secondAssetID)
	for _, route := range append(facetRoutes, "/certificates") {
		firstPage := clientGet(firstClient, clientAssetPath+route+"?limit=1&page=1", http.StatusOK)
		assertField(t, objectField(t, firstPage, "meta"), "total", 1)
		if rows := dataArray(t, firstPage); len(rows) != 1 {
			t.Fatalf("visible projection %q returned %d rows", route, len(rows))
		}
	}
	clientGet(firstClient, "/asset/"+stringField(t, warehouse, "asset_id"), http.StatusNotFound)
	assertField(t, clientGet(firstClient, "/asset/"+assetID+"/certificate-summary", http.StatusOK), "certificate_count", 1)
	queries := db.New(h.pool)
	if _, err := queries.GetAssetCertificateSummary(context.Background(), db.GetAssetCertificateSummaryParams{
		AssetID: uuid.MustParse(assetID), AsOf: utils.DubaiDocumentDate(time.Now()),
	}); !errors.Is(err, pgx.ErrNoRows) {
		t.Fatalf("empty client identity must not select staff scope: %v", err)
	}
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
	for _, table := range []string{"users", "product_access"} {
		ctx := context.Background()
		suspend := "UPDATE " + table + " SET status = 'SUSPENDED' WHERE user_id = $1"
		if _, err := h.pool.Exec(ctx, suspend, reader.UserID); err != nil {
			t.Fatal(err)
		}
		clientGet(firstClient, "/assets", http.StatusForbidden)
		if _, err := queries.GetClientCertificateFileForUser(ctx, db.GetClientCertificateFileForUserParams{
			CertificateID: uuid.MustParse(certificateID), UserID: reader.UserID,
		}); !errors.Is(err, pgx.ErrNoRows) {
			t.Fatalf("suspended %s must also deny access in the query: %v", table, err)
		}
		restore := "UPDATE " + table + " SET status = 'ACTIVE' WHERE user_id = $1"
		if _, err := h.pool.Exec(ctx, restore, reader.UserID); err != nil {
			t.Fatal(err)
		}
	}
	beforeArchive := projectStamp(t, h, projectID)
	admin(http.MethodPut, "/v1/project/"+projectID, map[string]any{"updated_at": projectStamp(t, h, projectID), "project_name": newName, "status": "ARCHIVED"}, http.StatusOK)
	admin(http.MethodPut, "/v1/project/"+projectID, map[string]any{"updated_at": beforeArchive, "project_name": newName, "status": "ACTIVE"}, http.StatusConflict)
	assertHidden(firstClient)
	assertField(t, objectField(t, clientGet(firstClient, "/assets?limit=1&page=1", http.StatusOK), "meta"), "total", 0)
	clientGet(secondClient, "/asset/"+secondAssetID, http.StatusOK)
	assertField(t, admin(http.MethodGet, path, nil, http.StatusOK), "assigned_project_id", projectID)
	assertField(t, admin(http.MethodGet, path+"/certificate-summary", nil, http.StatusOK), "certificate_count", 1)
	admin(http.MethodPut, "/v1/project/"+projectID, map[string]any{"updated_at": projectStamp(t, h, projectID), "project_name": newName, "status": "ACTIVE"}, http.StatusOK)

	grantRoute := "/v1/user/" + reader.UserID.String() + "/project-access"
	setGrant := func(t *testing.T, status string) {
		t.Helper()
		performJSONRequest(t, h.router, h.adminToken, http.MethodPost, grantRoute,
			map[string]any{"project_id": projectID, "status": status}, http.StatusOK)
	}
	setGrant(t, "SUSPENDED")
	assertHidden(firstClient)
	assertField(t, objectField(t, clientGet(firstClient, "/assets", http.StatusOK), "meta"), "total", 0)
	clientGet(secondClient, "/asset/"+secondAssetID, http.StatusOK)
	setGrant(t, "ACTIVE")
	t.Run("issued download remains usable after grant suspension", func(t *testing.T) {
		requireStorageIntegrationEnv(t)
		if !utils.IsolatedTestStorageEnabled() {
			t.Skip("run with the isolated storage journal")
		}
		ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
		defer cancel()
		objectKey, err := utils.PrepareObjectKey(storedKey)
		if err != nil {
			t.Fatal(err)
		}
		pdf, err := os.ReadFile("../tests/regression/fixtures/sample-certificate.pdf")
		if err != nil {
			t.Fatal(err)
		}
		if err := utils.UploadImmutablePreparedBytes(ctx, objectKey, "application/pdf", pdf); err != nil {
			t.Fatal(err)
		}
		if _, err := h.pool.Exec(ctx, "UPDATE certificates SET certificate_file = $1 WHERE certificate_id = $2", objectKey, certificateID); err != nil {
			t.Fatal(err)
		}
		link := performJSONRequest(t, h.router, firstClient, http.MethodGet, "/v1/client"+clientFilePath, nil, http.StatusOK)
		issuedURL := stringField(t, decodeObject(t, link), "url")
		setGrant(t, "SUSPENDED")
		defer setGrant(t, "ACTIVE")
		performJSONRequest(t, h.router, firstClient, http.MethodGet, "/v1/client"+clientFilePath, nil, http.StatusNotFound)
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, issuedURL, nil)
		if err != nil {
			t.Fatal("could not build the issued download request")
		}
		response, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal("could not fetch the previously issued download")
		}
		defer response.Body.Close()
		body, err := io.ReadAll(io.LimitReader(response.Body, int64(len(pdf))+1))
		if err != nil || response.StatusCode != http.StatusOK || !bytes.Equal(body, pdf) {
			t.Fatalf("previously issued download returned status %d and %d bytes: %v", response.StatusCode, len(body), err)
		}
	})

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
	migration := func(name, direction string) {
		t.Helper()
		sql, err := os.ReadFile("db/migrations/" + name + "." + direction + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		exec(string(sql))
	}
	suffix := uuid.NewString()
	confirmedLabel, uncertainLabel := "Established "+suffix, "Recently reused "+suffix
	// The visibility view depends on the project assignment column.
	migration("000081_client_visible_assets", "down")
	migration("000068_equipment_project_identity", "down")
	exec("INSERT INTO projects (project_name, status, created_at) VALUES ($1, 'ARCHIVED', '2025-01-01'), ($2, 'ACTIVE', '2025-03-01')", confirmedLabel, uncertainLabel)
	exec(`INSERT INTO assets (display_id, name, status, assigned_project, created_at)
		VALUES ('AS-10001', 'Confirmed', 'ACTIVE', $1, '2025-02-01'),
		       ('AS-10002', 'Review', 'ACTIVE', $2, '2025-02-01'),
		       ('AS-10003', 'Warehouse', 'ACTIVE', '', '2025-02-01')`, confirmedLabel, uncertainLabel)
	migration("000068_equipment_project_identity", "up")
	migration("000081_client_visible_assets", "up")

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
		map[string]any{"version": 1, "components": []map[string]any{defaultComponent}}, http.StatusOK)
	renamed := label + " renamed"
	performJSONRequest(t, h.router, h.adminToken, http.MethodPut, "/v1/project/"+projectID, map[string]any{"updated_at": projectStamp(t, h, projectID),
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
