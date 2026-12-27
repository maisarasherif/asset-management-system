package main_test

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/maisarasherif/asset-management-system/ams-server/controllers"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
)

func TestCatalogScopeCategorySavesAreAtomic(t *testing.T) {
	h := setupIntegrationTest(t)
	const scopes = "/v1/catalog-scope"
	call := func(t *testing.T, method, path string, payload any, status int) map[string]any {
		t.Helper()
		return decodeObject(t, performJSONRequest(t, h.router, h.adminToken, method, path, payload, status))
	}
	source := scopes + "/" + stringField(t, call(t, http.MethodPost, scopes,
		map[string]string{"scope_name": "A6 original catalog"}, http.StatusCreated), "scope_id")
	main := func(name string, order int) map[string]any {
		return map[string]any{"main_category_name": name, "sort_order": order, "description": "Main description"}
	}
	mainID := stringField(t, call(t, http.MethodPost, source+"/main-category", main("A6 main", 1), http.StatusCreated), "main_category_id")
	otherMainID := stringField(t, call(t, http.MethodPost, source+"/main-category", main("A6 other main", 2), http.StatusCreated), "main_category_id")
	category := func(name string, order int) map[string]any {
		return map[string]any{"category_name": name, "sort_order": order, "main_category_id": mainID, "description": "Child description"}
	}
	categoryID := stringField(t, call(t, http.MethodPost, source+"/category", category("A6 child", 1), http.StatusCreated), "category_id")
	call(t, http.MethodPost, source+"/category", category("A6 other child", 2), http.StatusCreated)
	copyScope := scopes + "/" + stringField(t, call(t, http.MethodPost, source+"/duplicate",
		map[string]string{"scope_name": "A6 catalog copy"}, http.StatusCreated), "scope_id")

	for _, level := range []struct {
		name, listPath, memberID, dictionaryID, originalID, originalName string
		input                                                            func(string, int) map[string]any
	}{
		{"main-category", "/main-categories", "scope_main_category_id", "main_category_id", mainID, "A6 main", main},
		{"category", "/categories", "scope_category_id", "category_id", categoryID, "A6 child", category},
	} {
		t.Run(level.name, func(t *testing.T) {
			read := func(scope string) map[string]any {
				t.Helper()
				for _, row := range dataArray(t, call(t, http.MethodGet, scope+level.listPath, nil, http.StatusOK)) {
					if row[level.dictionaryID] == level.originalID {
						return row
					}
				}
				t.Fatalf("shared %s is missing from %s", level.name, scope)
				return nil
			}
			nameField := strings.ReplaceAll(level.name, "-", "_") + "_name"
			path := scopes + "-" + level.name + "/" + stringField(t, read(copyScope), level.memberID)
			rejected := level.input("Rejected rename", 2)
			rejected["description"] = "Rejected description"
			call(t, http.MethodPut, path, rejected, http.StatusConflict)
			for _, scope := range []string{source, copyScope} {
				row := read(scope)
				assertField(t, row, nameField, level.originalName)
				assertField(t, row, "description", level.input(level.originalName, 1)["description"])
				assertField(t, row, "sort_order", 1)
			}

			orphanName := "Rejected new " + level.name
			call(t, http.MethodPost, copyScope+"/"+level.name, level.input(orphanName, 2), http.StatusConflict)
			var orphan bool
			if err := h.pool.QueryRow(context.Background(), `SELECT EXISTS (
				SELECT 1 FROM main_categories WHERE main_category_name = $1
				UNION ALL SELECT 1 FROM categories WHERE category_name = $1
			)`, orphanName).Scan(&orphan); err != nil || orphan {
				t.Fatalf("rejected creation must leave no dictionary row: found=%t, error=%v", orphan, err)
			}

			renamed := level.originalName + " renamed"
			valid := level.input(renamed, 3)
			if level.name == "category" {
				valid["main_category_id"] = otherMainID
			}
			call(t, http.MethodPut, path, valid, http.StatusOK)
			originalRow, copyRow := read(source), read(copyScope)
			assertField(t, originalRow, nameField, renamed)
			assertField(t, copyRow, nameField, renamed)
			assertField(t, originalRow, "sort_order", 1)
			assertField(t, copyRow, "sort_order", 3)
			if level.name == "category" {
				assertField(t, originalRow, "main_category_id", mainID)
				assertField(t, copyRow, "main_category_id", otherMainID)
			}
		})
	}
}

func TestTemplateConfigurationRejectsStaleSave(t *testing.T) {
	h := setupIntegrationTest(t)
	category := createCategory(t, h, createMainCategory(t, h, "Concurrency"), "Components")
	testID := createTestType(t, h, "Template concurrency test", 12)
	template := createTemplate(t, h, "Stale template")
	path := "/v1/template/" + template + "/configuration"
	read := func() map[string]any {
		return decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodGet, path+"?include_version=true", nil, http.StatusOK))
	}
	first, second := read(), read()
	components := func(name string) []map[string]any {
		return []map[string]any{templateComponentPayload(category, name, []string{testID})}
	}
	performJSONRequest(t, h.router, h.adminToken, http.MethodPut, path, map[string]any{
		"components": components("Unversioned"),
	}, http.StatusBadRequest)
	performJSONRequest(t, h.router, h.adminToken, http.MethodPut, path, map[string]any{
		"version": first["version"], "components": components("First operator's component"),
	}, http.StatusOK)
	conflict := decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodPut, path, map[string]any{
		"version": second["version"], "components": []any{},
	}, http.StatusConflict))
	assertField(t, conflict, "error", "The template changed. Reopen it and try again.")
	current := read()
	assertField(t, current, "version", 2)
	assertField(t, current["components"].([]any)[0].(map[string]any), "name", "First operator's component")
	performJSONRequest(t, h.router, h.adminToken, http.MethodPut, path, map[string]any{
		"version": current["version"], "components": []map[string]any{
			templateComponentPayload(uuid.NewString(), "Invalid category", []string{testID}),
		},
	}, http.StatusNotFound)
	assertField(t, read(), "version", 2)

	// The standalone component and test routes also invalidate an open configuration.
	component := decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodPost,
		"/v1/template/"+template+"/component", components("Standalone component")[0], http.StatusCreated))
	componentID := stringField(t, component, "template_component_id")
	assignment := decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodPost,
		"/v1/template-component/"+componentID+"/test", map[string]any{
			"test_id": testID,
		}, http.StatusCreated))
	performJSONRequest(t, h.router, h.adminToken, http.MethodPut, path, map[string]any{
		"version": current["version"], "components": []any{},
	}, http.StatusConflict)
	assertField(t, read(), "version", 4)
	performJSONRequest(t, h.router, h.adminToken, http.MethodDelete,
		"/v1/template-component-test/"+stringField(t, assignment, "template_component_test_id"), nil, http.StatusOK)
	performJSONRequest(t, h.router, h.adminToken, http.MethodDelete,
		"/v1/template-component/"+componentID, nil, http.StatusOK)
	assertField(t, read(), "version", 6)
}

func TestTemplateConfigurationReadsOneSnapshot(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	category := createCategory(t, h, createMainCategory(t, h, "Snapshot"), "Components")
	template := createTemplate(t, h, "Snapshot template")
	oldTest := createTestType(t, h, "Old restricted test", 12)
	newTest := createTestType(t, h, "New restricted test", 12)
	queries := db.New(h.pool)
	qualification := func(code string) uuid.UUID {
		t.Helper()
		row, err := queries.CreateCompetencyCategory(ctx, db.CreateCompetencyCategoryParams{
			CategoryCode: code, CategoryName: code, Active: true,
		})
		if err != nil {
			t.Fatal(err)
		}
		return row.CompetencyCategoryID
	}
	oldRule, newRule := qualification("OLD_RULE"), qualification("NEW_RULE")
	path := "/v1/template/" + template + "/configuration"
	performJSONRequest(t, h.router, h.adminToken, http.MethodPut, path, map[string]any{
		"version": 1, "components": []map[string]any{
			templateComponentPayloadWithTestRules(category, "Snapshot component", []map[string]any{
				{"test_id": oldTest, "competency_category_ids": []string{oldRule.String()}},
			}),
		},
	}, http.StatusOK)
	versionedPath := path + "?include_version=true"
	initial := decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodGet, versionedPath, nil, http.StatusOK))
	component := initial["components"].([]any)[0].(map[string]any)
	componentID := uuid.MustParse(stringField(t, component, "template_component_id"))

	writer, err := h.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer writer.Rollback(context.Background())
	// Stop the reader at its rule query after it has read the template and test assignments.
	if _, err := writer.Exec(ctx, "LOCK TABLE template_component_test_competency_categories IN ACCESS EXCLUSIVE MODE"); err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodGet, versionedPath, nil).WithContext(ctx)
	request.Header.Set("Authorization", "Bearer "+h.adminToken)
	response := httptest.NewRecorder()
	readDone := make(chan struct{})
	go func() {
		defer close(readDone)
		h.router.ServeHTTP(response, request)
	}()
	for {
		var waiting bool
		if err := h.pool.QueryRow(ctx, `SELECT EXISTS (
			SELECT 1 FROM pg_locks
			WHERE relation = 'template_component_test_competency_categories'::regclass
			  AND mode = 'AccessShareLock' AND NOT granted
		)`).Scan(&waiting); err != nil {
			t.Fatalf("configuration never reached the rule read: %v", err)
		}
		if waiting {
			break
		}
		select {
		case <-readDone:
			t.Fatalf("configuration finished before reaching the locked rules: %s", response.Body.String())
		case <-time.After(10 * time.Millisecond):
		}
	}
	writes := queries.WithTx(writer)
	if n, err := writes.AdvanceTemplateConfigurationVersion(ctx, db.AdvanceTemplateConfigurationVersionParams{
		TemplateID: uuid.MustParse(template), Version: 2,
	}); err != nil || n != 1 {
		t.Fatalf("advance version: rows=%d, err=%v", n, err)
	}
	if _, err := writes.DeleteTemplateComponentTestsByComponentID(ctx, componentID); err != nil {
		t.Fatal(err)
	}
	replacement, err := writes.CreateTemplateComponentTest(ctx, db.CreateTemplateComponentTestParams{
		TemplateComponentID: componentID, TestID: uuid.MustParse(newTest),
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := writer.Exec(ctx, `INSERT INTO template_component_test_competency_categories
		(template_component_test_id, competency_category_id) VALUES ($1, $2)`, replacement.TemplateComponentTestID, newRule); err != nil {
		t.Fatal(err)
	}
	if err := writer.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	select {
	case <-readDone:
	case <-ctx.Done():
		t.Fatal("configuration did not finish after the writer committed")
	}
	if response.Code != http.StatusOK {
		t.Fatalf("configuration returned %d: %s", response.Code, response.Body.String())
	}
	assertConfiguration := func(body map[string]any, version int, testID string, rule uuid.UUID) {
		t.Helper()
		assertField(t, body, "version", version)
		component := body["components"].([]any)[0].(map[string]any)
		test := component["tests"].([]any)[0].(map[string]any)
		assertField(t, test, "test_id", testID)
		assertField(t, test, "competency_category_ids", []any{rule.String()})
	}
	assertConfiguration(decodeObject(t, response.Body.Bytes()), 2, oldTest, oldRule)
	fresh := decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodGet, versionedPath, nil, http.StatusOK))
	assertConfiguration(fresh, 3, newTest, newRule)
}

type templateRuleQueryTracer struct {
	reads int
}

func (tracer *templateRuleQueryTracer) TraceQueryStart(ctx context.Context, _ *pgx.Conn, query pgx.TraceQueryStartData) context.Context {
	if strings.Contains(query.SQL, "FROM template_component_test_competency_categories") {
		tracer.reads++
	}
	return ctx
}

func (*templateRuleQueryTracer) TraceQueryEnd(context.Context, *pgx.Conn, pgx.TraceQueryEndData) {}

func TestTemplateConfigurationBatchesSignerRequirements(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx := context.Background()
	queries := db.New(h.pool)
	category := createCategory(t, h, createMainCategory(t, h, "Batch signers"), "Components")
	createSigner := func(name string) uuid.UUID {
		t.Helper()
		signer, err := queries.CreateCompetencyCategory(ctx, db.CreateCompetencyCategoryParams{
			CategoryCode: name, CategoryName: name, Active: true,
		})
		if err != nil {
			t.Fatal(err)
		}
		return signer.CompetencyCategoryID
	}
	alpha, zulu := createSigner("ALPHA_BATCH"), createSigner("ZULU_BATCH")

	tracer := &templateRuleQueryTracer{}
	config := h.pool.Config()
	config.ConnConfig.Tracer = tracer
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	// Trace handler queries without including authentication or fixture setup.
	reader := gin.New()
	reader.GET("/v1/template/:template_id/configuration", controllers.GetTemplateConfiguration(pool))
	reader.GET("/v1/template-component/:template_component_id/tests", controllers.GetTemplateComponentTests(pool))

	for _, testCount := range []int{0, 1, 100} {
		t.Run(fmt.Sprintf("%d tests", testCount), func(t *testing.T) {
			template := createTemplate(t, h, fmt.Sprintf("Signer batch %d", testCount))
			assignments := make([]map[string]any, 0, testCount)
			for i := range testCount {
				id := createTestType(t, h, fmt.Sprintf("Signer batch %d test %d", testCount, i), 12)
				assignment := map[string]any{"test_id": id}
				if i == 0 {
					assignment["competency_category_ids"] = []string{zulu.String(), alpha.String()}
				}
				if i == testCount-1 && i != 0 {
					assignment["competency_category_ids"] = []string{zulu.String()}
				}
				assignments = append(assignments, assignment)
			}
			path := "/v1/template/" + template + "/configuration"
			if testCount == 0 {
				// The component creation endpoint allows a component before tests are assigned.
				performJSONRequest(t, h.router, h.adminToken, http.MethodPost, "/v1/template/"+template+"/component", map[string]any{
					"category_id": category, "name": "Batch component", "safety_critical": "NO",
				}, http.StatusCreated)
			} else {
				performJSONRequest(t, h.router, h.adminToken, http.MethodPut, path, map[string]any{
					"version": 1, "components": []map[string]any{
						templateComponentPayloadWithTestRules(category, "Batch component", assignments),
					},
				}, http.StatusOK)
			}
			deactivateZulu := testCount == 100
			if deactivateZulu {
				if _, err := queries.UpdateCompetencyCategory(ctx, db.UpdateCompetencyCategoryParams{
					CompetencyCategoryID: zulu, CategoryCode: "ZULU_BATCH", CategoryName: "ZULU_BATCH", Active: false,
				}); err != nil {
					t.Fatal(err)
				}
			}

			wantReads := 0
			if testCount > 0 {
				wantReads = 1
			}
			read := func(path string) []byte {
				t.Helper()
				tracer.reads = 0
				body := performJSONRequest(t, reader, "", http.MethodGet, path, nil, http.StatusOK)
				if tracer.reads != wantReads {
					t.Fatalf("%s ran %d signer queries, want %d", path, tracer.reads, wantReads)
				}
				return body
			}
			versioned := decodeObject(t, read(path+"?include_version=true"))
			assertField(t, versioned, "version", 2)
			component := versioned["components"].([]any)[0].(map[string]any)
			tests := component["tests"].([]any)
			if len(tests) != testCount {
				t.Fatalf("got %d assigned tests, want %d", len(tests), testCount)
			}
			for i, row := range tests {
				test := row.(map[string]any)
				assertField(t, test, "test_id", assignments[i]["test_id"])
				wantIDs := []any{}
				switch {
				case i == 0:
					wantIDs = []any{alpha.String(), zulu.String()}
				case i == testCount-1:
					wantIDs = []any{zulu.String()}
				}
				assertField(t, test, "competency_category_ids", wantIDs)
				rules := test["allowed_competency_categories"].([]any)
				if len(rules) != len(wantIDs) {
					t.Fatalf("test %d returned %d rules, want %d", i, len(rules), len(wantIDs))
				}
				for j, rule := range rules {
					assertField(t, rule.(map[string]any), "competency_category_id", wantIDs[j])
					assertField(t, rule.(map[string]any), "active", !deactivateZulu || wantIDs[j] == alpha.String())
				}
			}
			legacy := decodeArray(t, read(path))
			if !reflect.DeepEqual(legacy[0], component) {
				t.Fatal("legacy configuration differs from versioned configuration")
			}
			componentPath := "/v1/template-component/" + stringField(t, component, "template_component_id") + "/tests"
			componentTests := decodeArray(t, read(componentPath))
			if len(componentTests) != testCount {
				t.Fatalf("component endpoint returned %d tests, want %d", len(componentTests), testCount)
			}
			for i, test := range componentTests {
				if !reflect.DeepEqual(test, tests[i]) {
					t.Fatalf("component endpoint differs at test %d", i)
				}
			}
		})
	}
}

func TestTemplateConfigurationCategoryMappingsAcrossScopes(t *testing.T) {
	h := setupIntegrationTest(t)
	call := func(method, path string, payload any, status int) map[string]any {
		t.Helper()
		return decodeObject(t, performJSONRequest(t, h.router, h.adminToken, method, "/v1"+path, payload, status))
	}
	mainName, categoryName := "Template filter parent", "Template filter category"
	mainID := createMainCategory(t, h, mainName)
	categoryID := createCategory(t, h, mainID, categoryName)
	defaultScopeID := stringField(t, call(http.MethodGet, "/catalog-scopes/default", nil, http.StatusOK), "scope_id")
	alternateScopeID := stringField(t, call(http.MethodPost, "/catalog-scope", map[string]any{
		"scope_name": "Template filter alternate scope",
	}, http.StatusCreated), "scope_id")
	call(http.MethodPost, "/catalog-scope/"+alternateScopeID+"/main-category", map[string]any{
		"main_category_name": mainName, "sort_order": 1,
	}, http.StatusCreated)
	call(http.MethodPost, "/catalog-scope/"+alternateScopeID+"/category", map[string]any{
		"main_category_id": mainID, "category_name": categoryName, "sort_order": 1,
	}, http.StatusCreated)

	testID := createTestType(t, h, "Template filter test", 12)
	testSearch := call(http.MethodGet, "/test-types/search?page=1&limit=20&search=Template+filter+test", nil, http.StatusOK)
	if !slices.ContainsFunc(dataArray(t, testSearch), func(row map[string]any) bool { return row["test_id"] == testID }) {
		t.Fatalf("test type picker did not return the saved test %s", testID)
	}
	scopes := decodeArray(t, performJSONRequest(t, h.router, h.adminToken, http.MethodGet, "/v1/catalog-scopes", nil, http.StatusOK))
	var components []map[string]any
	wantByName := make(map[string]string)
	for _, scopeID := range []string{defaultScopeID, alternateScopeID} {
		if !slices.ContainsFunc(scopes, func(scope map[string]any) bool { return scope["scope_id"] == scopeID }) {
			t.Fatalf("catalog scope list omitted %s", scopeID)
		}
		categories := call(http.MethodGet, "/catalog-scope/"+scopeID+"/categories?main_category_id="+mainID, nil, http.StatusOK)
		items := dataArray(t, categories)
		if len(items) != 1 {
			t.Fatalf("expected one category in scope %s, got %d", scopeID, len(items))
		}
		assertField(t, items[0], "category_id", categoryID)
		assertField(t, items[0], "scope_id", scopeID)
		assertField(t, items[0], "main_category_id", mainID)
		assertField(t, items[0], "main_category_name", mainName)
		assertField(t, items[0], "category_name", categoryName)
		mappingID := stringField(t, items[0], "scope_category_id")
		name := "Component for scope " + scopeID
		component := templateComponentPayload(categoryID, name, []string{testID})
		component["scope_category_id"] = mappingID
		components = append(components, component)
		wantByName[name] = mappingID
	}
	if components[0]["scope_category_id"] == components[1]["scope_category_id"] {
		t.Fatal("the same category should have distinct mappings in different scopes")
	}

	path := "/v1/template/" + createTemplate(t, h, "Cross-scope category filter") + "/configuration"
	performJSONRequest(t, h.router, h.adminToken, http.MethodPut, path, map[string]any{"version": 1, "components": components}, http.StatusOK)
	configuration := decodeArray(t, performJSONRequest(t, h.router, h.adminToken, http.MethodGet, path, nil, http.StatusOK))
	for _, component := range configuration {
		name := stringField(t, component, "name")
		assertField(t, component, "category_id", categoryID)
		assertField(t, component, "scope_category_id", wantByName[name])
		delete(wantByName, name)
	}
	if len(wantByName) != 0 {
		t.Fatalf("configuration omitted components %v", wantByName)
	}
}

func TestAssetWorkspaceCatalogOrder(t *testing.T) {
	h := setupIntegrationTest(t)
	call := func(method, path string, payload any, status int) map[string]any {
		t.Helper()
		return decodeObject(t, performJSONRequest(t, h.router, h.adminToken, method, "/v1"+path, payload, status))
	}
	scopeID := stringField(t, call(http.MethodPost, "/catalog-scope", map[string]any{
		"scope_name": "Asset workspace order",
	}, http.StatusCreated), "scope_id")
	scopePath := "/catalog-scope/" + scopeID
	parent := func(name string, order int) string {
		t.Helper()
		return stringField(t, call(http.MethodPost, scopePath+"/main-category", map[string]any{
			"main_category_name": name, "sort_order": order,
		}, http.StatusCreated), "main_category_id")
	}
	other := parent("A lower priority group", 2)
	priority := parent("Z higher priority group", 1)
	category := func(parentID, name string, order int) map[string]any {
		t.Helper()
		return call(http.MethodPost, scopePath+"/category", map[string]any{
			"main_category_id": parentID, "category_name": name, "sort_order": order,
		}, http.StatusCreated)
	}
	first := category(priority, "Z first category", 1)
	second := category(priority, "M second category", 2)
	third := category(other, "A later group category", 1)
	assetID := stringField(t, createAsset(t, h, map[string]any{
		"name": "Asset with catalog order", "status": "ACTIVE",
	}), "asset_id")
	add := func(mapping map[string]any, name string) string {
		t.Helper()
		payload := componentPayload(assetID, stringField(t, mapping, "category_id"), name)
		payload["scope_category_id"] = stringField(t, mapping, "scope_category_id")
		return stringField(t, createComponent(t, h, payload), "component_id")
	}
	firstID := add(first, "Priority first component")
	thirdID := add(third, "Later group component")
	secondID := add(second, "Priority second component")
	componentsPath := "/components/asset/" + assetID
	categoryPath := "/asset/" + assetID + "/component-categories"
	for index, componentID := range []string{firstID, secondID, thirdID} {
		query := fmt.Sprintf("?sort=CATALOG&limit=1&page=%d", index+1)
		components := dataArray(t, call(http.MethodGet, componentsPath+query, nil, http.StatusOK))
		if len(components) != 1 {
			t.Fatalf("expected one component on page %d, got %d", index+1, len(components))
		}
		assertField(t, components[0], "component_id", componentID)

		categories := dataArray(t, call(http.MethodGet, categoryPath+query, nil, http.StatusOK))
		if len(categories) != 1 {
			t.Fatalf("expected one category on page %d, got %d", index+1, len(categories))
		}
		mapping := []map[string]any{first, second, third}[index]
		assertField(t, categories[0], "category_id", stringField(t, mapping, "scope_category_id"))
	}
	selectedCategory := stringField(t, second, "scope_category_id")
	filtered := call(http.MethodGet, componentsPath+"?sort=CATALOG&component_kind=NORMAL&category_id="+selectedCategory, nil, http.StatusOK)
	assertField(t, objectField(t, filtered, "meta"), "total", 1)
	filteredRows := dataArray(t, filtered)
	if len(filteredRows) != 1 {
		t.Fatalf("expected one component in the selected category, got %d", len(filteredRows))
	}
	assertField(t, filteredRows[0], "component_id", secondID)
	assertField(t, filteredRows[0], "component_kind", "NORMAL")
	assertField(t, filteredRows[0], "scope_category_id", selectedCategory)

	latest := dataArray(t, call(http.MethodGet, componentsPath+"?limit=1", nil, http.StatusOK))
	if len(latest) != 1 {
		t.Fatalf("expected one component in the default sort, got %d", len(latest))
	}
	assertField(t, latest[0], "component_id", secondID)

	call(http.MethodPut, "/catalog-scope-category/"+stringField(t, first, "scope_category_id"), map[string]any{
		"main_category_id": priority, "category_name": "Z first category", "sort_order": 3,
	}, http.StatusOK)
	reordered := dataArray(t, call(http.MethodGet, componentsPath+"?sort=CATALOG&limit=1", nil, http.StatusOK))
	if len(reordered) != 1 {
		t.Fatalf("expected one component after reordering, got %d", len(reordered))
	}
	assertField(t, reordered[0], "component_id", secondID)

	newerID := add(second, "Priority newer component")
	for index, componentID := range []string{newerID, secondID} {
		query := fmt.Sprintf("?sort=CATALOG&component_kind=NORMAL&category_id=%s&limit=1&page=%d", selectedCategory, index+1)
		page := call(http.MethodGet, componentsPath+query, nil, http.StatusOK)
		assertField(t, objectField(t, page, "meta"), "total", 2)
		rows := dataArray(t, page)
		if len(rows) != 1 {
			t.Fatalf("expected one component on category page %d, got %d", index+1, len(rows))
		}
		assertField(t, rows[0], "component_id", componentID)
	}
	searchPath := componentsPath + "?sort=CATALOG&component_kind=NORMAL&search=Later+group"
	matches := dataArray(t, call(http.MethodGet, searchPath, nil, http.StatusOK))
	if len(matches) != 1 {
		t.Fatalf("expected asset-wide search to find the later category's component, got %d results", len(matches))
	}
	assertField(t, matches[0], "component_id", thirdID)
	scopedSearch := call(http.MethodGet, searchPath+"&category_id="+selectedCategory, nil, http.StatusOK)
	assertField(t, objectField(t, scopedSearch, "meta"), "total", 0)
}
