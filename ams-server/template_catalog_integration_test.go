package main_test

import (
	"fmt"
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
