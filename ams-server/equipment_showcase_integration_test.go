package main_test

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"
)

func TestDivingComponentWorkspaceRecord(t *testing.T) {
	h := setupIntegrationTest(t)
	divingType := createEquipmentType(t, h, "Diving Systems", 30)
	project := ensureIntegrationProject(t, h, "Diving component workspace project")
	spread := createAsset(t, h, map[string]any{
		"name": "Workspace diving spread", "status": "ACTIVE", "equipment_type_id": divingType,
		"assigned_project_id": project, "location": "Wet workshop", "serial_numbers": "WS-101",
		"manufacturer": "Test Marine", "model": "DS 100", "system_class": "Class A",
		"datasheet": "https://example.invalid/workspace-datasheet.pdf",
	})
	warehouse := createAsset(t, h, map[string]any{"name": "Workspace warehouse asset", "status": "ACTIVE"})
	staff := createIntegrationUserToken(t, h.pool, "Workspace", "Staff", "workspace-record@example.test", "staff-password", "USER")
	getRecord := func(id string) map[string]any {
		return decodeObject(t, performJSONRequest(t, h.router, staff, http.MethodGet, "/v1/asset/"+id, nil, http.StatusOK))
	}
	spreadID := stringField(t, spread, "asset_id")
	record := getRecord(spreadID)
	for field, expected := range map[string]string{
		"asset_id": spreadID, "register_scope": "DIVING_SYSTEMS", "assigned_project_id": project,
		"assigned_project": "Diving component workspace project", "location": "Wet workshop", "serial_numbers": "WS-101",
		"manufacturer": "Test Marine", "model": "DS 100", "system_class": "Class A",
		"datasheet": "https://example.invalid/workspace-datasheet.pdf",
	} {
		assertField(t, record, field, expected)
	}
	warehouseRecord := getRecord(stringField(t, warehouse, "asset_id"))
	assertField(t, warehouseRecord, "register_scope", "UNCLASSIFIED")
}

func TestEquipmentShowcase(t *testing.T) {
	h := setupIntegrationTest(t)
	call := func(method, path string, payload any, status int) map[string]any {
		t.Helper()
		return decodeObject(t, performJSONRequest(t, h.router, h.adminToken, method, "/v1"+path, payload, status))
	}
	emptyType := createEquipmentType(t, h, "Showcase workboats", 20)
	cover := "https://example.invalid/diving-equipment.jpg"
	createdType := call(http.MethodPost, "/equipment-type", map[string]any{
		"equipment_type_name": "Diving Equipment", "sort_order": 10, "cover_image_url": " " + cover + " ",
	}, http.StatusCreated)
	equipmentType := stringField(t, createdType, "equipment_type_id")
	typePath := "/equipment-type/" + equipmentType
	assertField(t, createdType, "cover_image_url", cover)
	call(http.MethodPut, typePath, map[string]any{
		"equipment_type_name": "Diving Equipment", "sort_order": 10, "description": "Diving tools",
	}, http.StatusOK)
	assertField(t, call(http.MethodGet, typePath, nil, http.StatusOK), "cover_image_url", cover)
	call(http.MethodPatch, typePath, map[string]any{"cover_image_url": "data:image/png;base64,AA"}, http.StatusBadRequest)
	call(http.MethodPatch, typePath, map[string]any{"cover_image_url": ""}, http.StatusOK)
	assertField(t, call(http.MethodGet, typePath, nil, http.StatusOK), "cover_image_url", "")
	call(http.MethodPatch, typePath, map[string]any{"cover_image_url": cover}, http.StatusOK)
	diveSystems := createEquipmentType(t, h, "Diving Systems", 30)
	testType := createTestType(t, h, "Showcase visual inspection", 12)
	photo := "https://example.invalid/showcase-generator.jpg"
	parent := createAsset(t, h, map[string]any{
		"name": "Showcase classified parent", "status": "ACTIVE", "equipment_type_id": equipmentType, "photo": photo,
	})
	parentID := stringField(t, parent, "asset_id")
	assertField(t, parent, "equipment_type_id", equipmentType)
	standalone := createAsset(t, h, map[string]any{
		"name": "Showcase standalone dive compressor", "status": "ACTIVE", "asset_kind": "SINGLE_EQUIPMENT",
		"single_equipment": map[string]any{"equipment_type_id": equipmentType, "test_type_ids": []string{testType}},
	})
	standaloneID := stringField(t, standalone, "asset_id")
	for _, id := range []string{parentID, standaloneID} {
		path := "/asset/" + id
		record := call(http.MethodGet, path, nil, http.StatusOK)
		assertField(t, record, "register_scope", "SHOWCASE")
		if id == parentID {
			assertField(t, record, "equipment_type_id", equipmentType)
		}
		bridge := stringField(t, record, "equipment_component_id")
		payload := map[string]any{"name": record["name"], "status": "ACTIVE", "serial_numbers": " A-01, A-02\tA-03\nB-04 ", "manufacturer": "Porto", "model": "D2"}
		call(http.MethodPut, path, payload, http.StatusOK)
		payload["serial_numbers"] = "a-01, A-01"
		payload["name"] = "Rejected edit"
		call(http.MethodPut, path, payload, http.StatusBadRequest)
		saved := call(http.MethodGet, path, nil, http.StatusOK)
		assertField(t, saved, "name", record["name"])
		assertField(t, saved, "serial_numbers", "A-01, A-02, A-03, B-04")
		assertField(t, saved, "equipment_component_id", bridge)
		assertField(t, saved, "manufacturer", "Porto")
		assertField(t, saved, "model", "D2")
	}
	matches := call(http.MethodGet, "/assets?scope=SHOWCASE&search=a-03&limit=1", nil, http.StatusOK)
	assertField(t, objectField(t, matches, "meta"), "total", 2)
	createAsset(t, h, map[string]any{"name": "Showcase unclassified equipment", "status": "ACTIVE"})
	spread := createAsset(t, h, map[string]any{
		"name": "Complete diving spread", "status": "ACTIVE", "equipment_type_id": diveSystems,
		"photo": "https://example.invalid/complete-dive-spread.jpg", "serial_numbers": "DS-041",
	})
	spreadID := stringField(t, spread, "asset_id")
	assertField(t, call(http.MethodGet, "/asset/"+spreadID, nil, http.StatusOK), "register_scope", "DIVING_SYSTEMS")
	systems := dataArray(t, call(http.MethodGet, "/assets?scope=DIVING_SYSTEMS", nil, http.StatusOK))
	if len(systems) != 1 || systems[0]["asset_id"] != spreadID {
		t.Fatalf("wrong diving systems: %v", systems)
	}
	assertField(t, systems[0], "serial_numbers", "DS-041")
	call(http.MethodPut, "/asset/"+spreadID, map[string]any{
		"name": "Complete diving spread", "status": "ACTIVE", "serial_numbers": "  DS-042  ",
		"manufacturer": "  Marine Systems  ", "model": "DS 400", "system_class": " Lloyd's Register ",
	}, http.StatusOK)
	diveSearch := dataArray(t, call(http.MethodGet, "/assets?scope=DIVING_SYSTEMS&search=ds-042", nil, http.StatusOK))
	if len(diveSearch) != 1 {
		t.Fatalf("expected the system serial number to be searchable, got %v", diveSearch)
	}
	assertField(t, diveSearch[0], "serial_numbers", "DS-042")
	assertField(t, diveSearch[0], "manufacturer", "Marine Systems")
	assertField(t, diveSearch[0], "model", "DS 400")
	assertField(t, diveSearch[0], "system_class", "Lloyd's Register")
	call(http.MethodPut, "/asset/"+spreadID, map[string]any{
		"name": "Complete diving spread", "status": "ACTIVE", "system_class": "",
	}, http.StatusOK)
	updatedSpread := call(http.MethodGet, "/asset/"+spreadID, nil, http.StatusOK)
	assertField(t, updatedSpread, "system_class", "")
	assertField(t, updatedSpread, "model", "DS 400")
	unclassified := dataArray(t, call(http.MethodGet, "/assets?scope=UNCLASSIFIED", nil, http.StatusOK))
	if len(unclassified) != 1 {
		t.Fatalf("wrong unclassified rows: %v", unclassified)
	}
	componentCategory := createCategory(t, h, createMainCategory(t, h, "Spread components"), "Air supply")
	component := componentPayload(spreadID, componentCategory, "Spread air system")
	component["assigned_project"] = ""
	componentID := stringField(t, createComponent(t, h, component), "component_id")

	typeResponse := performJSONRequest(t, h.router, h.adminToken, http.MethodGet, "/v1/equipment-showcase/types", nil, http.StatusOK)
	var types []map[string]any
	if err := json.Unmarshal(typeResponse, &types); err != nil {
		t.Fatal(err)
	}
	var matchingTypes []map[string]any
	for _, row := range types {
		if row["equipment_type_id"] == diveSystems {
			t.Fatalf("Diving Systems appeared among the Showcase types: %v", row)
		}
		if row["equipment_type_id"] == equipmentType || row["equipment_type_id"] == emptyType {
			matchingTypes = append(matchingTypes, row)
		}
	}
	if len(matchingTypes) != 2 {
		t.Fatalf("expected two fixture types, got %v", matchingTypes)
	}
	assertField(t, matchingTypes[0], "equipment_type_id", equipmentType)
	assertField(t, matchingTypes[0], "photo", cover)
	assertField(t, matchingTypes[1], "equipment_type_id", emptyType)
	assertField(t, matchingTypes[1], "photo", "")

	assetPath := "/assets?equipment_type_id=" + equipmentType
	assertField(t, objectField(t, call(http.MethodGet, assetPath+"&limit=1", nil, http.StatusOK), "meta"), "total", 2)
	found := dataArray(t, call(http.MethodGet, assetPath+"&search="+stringField(t, standalone, "display_id"), nil, http.StatusOK))
	if len(found) != 1 {
		t.Fatalf("expected one matching equipment reference, got %v", found)
	}
	assertField(t, found[0], "asset_id", standaloneID)
	assertField(t, objectField(t, call(http.MethodGet, "/assets?search=Showcase+unclassified+equipment", nil, http.StatusOK), "meta"), "total", 1)
	directorySystems := "/assets?equipment_type_id=" + diveSystems
	spreads := dataArray(t, call(http.MethodGet, directorySystems, nil, http.StatusOK))
	if len(spreads) != 1 {
		t.Fatalf("expected one complete spread in the directory, got %v", spreads)
	}
	assertField(t, spreads[0], "asset_id", spreadID)
	assertField(t, objectField(t, call(http.MethodGet, directorySystems+"&scope=SHOWCASE", nil, http.StatusOK), "meta"), "total", 0)
	showcase := call(http.MethodGet, "/assets?scope=SHOWCASE&limit=1", nil, http.StatusOK)
	assertField(t, objectField(t, showcase, "meta"), "total", 2)
	for _, row := range dataArray(t, call(http.MethodGet, "/assets?scope=SHOWCASE", nil, http.StatusOK)) {
		if row["asset_id"] != parentID && row["asset_id"] != standaloneID {
			t.Fatalf("unexpected asset in the Showcase list: %v", row)
		}
	}

	self := call(http.MethodGet, "/asset/"+standaloneID+"/single-equipment", nil, http.StatusOK)
	assertField(t, self, "equipment_type_id", equipmentType)
	record := createCertificate(t, h, map[string]any{
		"component_id": stringField(t, self, "self_component_id"), "test_id": testType,
		"certificate_name": "Showcase dated certificate", "external_number": "CERT-001", "issuing_authority": "Test inspector",
		"issue_date": time.Now().AddDate(0, -2, 0), "expiry_date": time.Now().AddDate(0, 0, -2),
	})
	assertField(t, record, "external_number", "CERT-001")
	certPath := "/certificate/" + stringField(t, record, "certificate_id")
	call(http.MethodPatch, certPath, map[string]any{"external_number": "CERT-002"}, http.StatusConflict)
	opened := call(http.MethodGet, certPath, nil, http.StatusOK)
	call(http.MethodPatch, certPath, map[string]any{
		"external_number": "CERT-002", "expected_renewal_version": opened["renewal_version"],
	}, http.StatusOK)
	assertField(t, call(http.MethodGet, certPath, nil, http.StatusOK), "external_number", "CERT-002")
	createCertificate(t, h, map[string]any{
		"component_id": componentID, "test_id": testType,
		"certificate_name": "Excluded spread certificate", "issuing_authority": "Test inspector",
		"issue_date": time.Now().AddDate(0, -2, 0), "expiry_date": time.Now().AddDate(0, 0, -2),
	})
	call(http.MethodPost, "/maintenance/quarantine", map[string]any{"asset_id": spreadID, "reason": "Spread inspection"}, http.StatusCreated)
	call(http.MethodPost, "/maintenance/quarantine", map[string]any{"asset_id": standaloneID, "reason": "Workshop inspection"}, http.StatusCreated)
	overviewPath := "/equipment-showcase/overview?equipment_type_id="
	overview := call(http.MethodGet, overviewPath+equipmentType, nil, http.StatusOK)
	assertField(t, overview, "total", 2)
	assertField(t, overview, "available", 1)
	assertField(t, overview, "quarantined", 1)
	assertField(t, overview, "certificate_attention", 1)
	allOverview := call(http.MethodGet, "/equipment-showcase/overview", nil, http.StatusOK)
	assertField(t, allOverview, "total", 2)
	assertField(t, allOverview, "quarantined", 1)
	assertField(t, allOverview, "certificate_attention", 1)
	assertField(t, call(http.MethodGet, overviewPath+diveSystems, nil, http.StatusOK), "total", 0)
	call(http.MethodPatch, "/equipment-type/"+diveSystems, map[string]any{"equipment_type_name": "Diving Systems archive"}, http.StatusOK)
	assertField(t, call(http.MethodGet, overviewPath+diveSystems, nil, http.StatusOK), "total", 0)
	assertField(t, call(http.MethodGet, overviewPath+emptyType, nil, http.StatusOK), "total", 0)
	call(http.MethodGet, overviewPath+"invalid", nil, http.StatusBadRequest)
	call(http.MethodGet, "/assets?equipment_type_id=invalid", nil, http.StatusBadRequest)
	call(http.MethodGet, "/assets?scope=invalid", nil, http.StatusBadRequest)
	performJSONRequest(t, h.router, "", http.MethodGet, "/v1/equipment-showcase/types", nil, http.StatusUnauthorized)

	update := map[string]any{"name": "Showcase renamed parent", "status": "ACTIVE"}
	call(http.MethodPut, "/asset/"+parentID, update, http.StatusOK)
	assertField(t, call(http.MethodGet, "/asset/"+parentID, nil, http.StatusOK), "equipment_type_id", equipmentType)
	update["equipment_type_id"] = emptyType
	call(http.MethodPut, "/asset/"+parentID, update, http.StatusOK)
	assertField(t, call(http.MethodGet, overviewPath+emptyType, nil, http.StatusOK), "total", 1)
	update["equipment_type_id"] = ""
	call(http.MethodPut, "/asset/"+parentID, update, http.StatusOK)
	assertField(t, call(http.MethodGet, "/asset/"+parentID, nil, http.StatusOK), "equipment_type_id", nil)
	update["equipment_type_id"] = emptyType
	call(http.MethodPut, "/asset/"+standaloneID, update, http.StatusBadRequest)
	path := "/asset/" + stringField(t, unclassified[0], "asset_id")
	call(http.MethodPatch, path, map[string]any{"equipment_type_id": equipmentType}, http.StatusOK)
	call(http.MethodPatch, path, map[string]any{"equipment_type_id": diveSystems}, http.StatusConflict)
	assigned := call(http.MethodGet, path, nil, http.StatusOK)
	assertField(t, assigned, "register_scope", "SHOWCASE")
	stringField(t, assigned, "equipment_component_id")
}
