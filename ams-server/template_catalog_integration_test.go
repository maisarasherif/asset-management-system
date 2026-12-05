package main_test

import (
	"net/http"
	"slices"
	"testing"
)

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
	performJSONRequest(t, h.router, h.adminToken, http.MethodPut, path, map[string]any{"components": components}, http.StatusOK)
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
