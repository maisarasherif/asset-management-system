package main_test

import (
	"context"
	"net/http"
	"testing"
)

func TestHRTrainingMatrixDocumentNumbers(t *testing.T) {
	h := setupIntegrationTest(t)
	const base = "/v1/hr-admin"
	person := createHRAdminPerson(t, h, "MATRIX-001", "Amina Example")
	otherPerson := createHRAdminPerson(t, h, "MATRIX-002", "Daniel Example")
	passportType := createComplianceRecordType(t, h, map[string]any{
		"subject_type": "PERSON", "type_name": "Passport Number", "renewal_behavior": "RENEWABLE", "active": true,
	})
	contractType := createComplianceRecordType(t, h, map[string]any{
		"subject_type": "PERSON", "type_name": "Employment Contract", "renewal_behavior": "RENEWABLE", "active": true,
	})
	passport := createComplianceRecord(t, h, map[string]any{
		"subject_type": "PERSON", "subject_id": person, "record_type_id": passportType,
		"issue_date": "2019-01-01T00:00:00Z", "expiry_date": "2025-11-29T21:00:00Z",
	})
	createComplianceRecord(t, h, map[string]any{
		"subject_type": "PERSON", "subject_id": person, "record_type_id": contractType,
		"issue_date": "2025-01-01T00:00:00Z", "expiry_date": "2026-11-29T21:00:00Z",
		"document_number": "CONTRACT-PRIVATE",
	})
	createComplianceRecord(t, h, map[string]any{
		"subject_type": "PERSON", "subject_id": otherPerson, "record_type_id": passportType,
		"issue_date": "2025-01-01T00:00:00Z", "expiry_date": "2028-01-01T00:00:00Z", "document_number": "OTHER-PASSPORT",
	})

	user := createIntegrationUserToken(t, h.pool, "HR", "User", "matrix-user@example.test", "matrix-user-password", "USER")
	grantHRAdminProductAccess(t, h, mustGetIntegrationUserByEmail(t, h.pool, "matrix-user@example.test").UserID.String(), "USER")
	viewer := createIntegrationUserToken(t, h.pool, "HR", "Viewer", "matrix-viewer@example.test", "matrix-viewer-password", "USER")
	grantHRAdminProductAccess(t, h, mustGetIntegrationUserByEmail(t, h.pool, "matrix-viewer@example.test").UserID.String(), "VIEWER")

	versionPath := base + "/compliance-records/" + passport
	first := decodeObject(t, performJSONRequest(t, h.router, user, http.MethodGet, versionPath+"/document-number", nil, http.StatusOK))
	versionID := stringField(t, first, "version_id")
	assertField(t, first, "document_number", nil)
	correctionPath := versionPath + "/versions/" + versionID + "/document-number"
	performJSONRequest(t, h.router, viewer, http.MethodGet, versionPath+"/document-number", nil, http.StatusForbidden)
	performJSONRequest(t, h.router, viewer, http.MethodPut, correctionPath, map[string]any{"document_number": "999"}, http.StatusForbidden)
	performJSONRequest(t, h.router, user, http.MethodPut, correctionPath, map[string]any{"document_number": "  00012345  "}, http.StatusNoContent)

	selection := map[string]any{
		"person_ids": []string{person}, "expiry_type_ids": []string{contractType}, "number_type_ids": []string{passportType},
	}
	performJSONRequest(t, h.router, viewer, http.MethodGet, base+"/training-matrix", nil, http.StatusForbidden)
	performJSONRequest(t, h.router, viewer, http.MethodPost, base+"/training-matrix/preview", selection, http.StatusForbidden)
	options := decodeObject(t, performJSONRequest(t, h.router, user, http.MethodGet, base+"/training-matrix", nil, http.StatusOK))
	if len(options["people"].([]any)) != 2 || len(options["record_types"].([]any)) != 2 {
		t.Fatalf("unexpected matrix options: %#v", options)
	}
	preview := func() map[string]map[string]any {
		t.Helper()
		result := make(map[string]map[string]any)
		for _, row := range decodeArray(t, performJSONRequest(t, h.router, user, http.MethodPost, base+"/training-matrix/preview", selection, http.StatusOK)) {
			assertField(t, row, "person_id", person)
			result[stringField(t, row, "record_type_id")] = row
		}
		return result
	}
	rows := preview()
	if len(rows) != 2 {
		t.Fatalf("expected two selected record types, got %#v", rows)
	}
	assertField(t, rows[passportType], "document_number", "00012345")
	assertField(t, rows[passportType], "expiry_date", "")
	assertField(t, rows[contractType], "document_number", "")
	assertField(t, rows[contractType], "expiry_date", "2026-11-30")

	selection["number_type_ids"] = []string{}
	rows = preview()
	if len(rows) != 1 || rows[passportType] != nil {
		t.Fatalf("unselected Passport record was included: %#v", rows)
	}
	selection["number_type_ids"] = []string{passportType}
	renewal := map[string]any{"issue_date": "2026-02-01T00:00:00Z", "expiry_date": "2030-01-01T00:00:00Z"}
	performJSONRequest(t, h.router, user, http.MethodPost, versionPath+"/versions", renewal, http.StatusBadRequest)
	renewal["document_number"] = "00023456"
	version := decodeObject(t, performJSONRequest(t, h.router, user, http.MethodPost, versionPath+"/versions", renewal, http.StatusCreated))
	assertField(t, version, "version_number", 2)
	assertField(t, version, "document_number", "00023456")
	performJSONRequest(t, h.router, user, http.MethodPut, correctionPath, map[string]any{"document_number": "STALE"}, http.StatusConflict)
	assertField(t, preview()[passportType], "document_number", "00023456")

	var oldNumber string
	if err := h.pool.QueryRow(context.Background(),
		"SELECT document_number FROM compliance_record_versions WHERE version_id = $1", versionID).Scan(&oldNumber); err != nil || oldNumber != "00012345" {
		t.Fatalf("superseded issued version did not retain its number: %q (%v)", oldNumber, err)
	}
	numberPath := versionPath + "/versions/" + stringField(t, version, "version_id") + "/document-number"
	performJSONRequest(t, h.router, user, http.MethodPut, numberPath, map[string]any{"document_number": ""}, http.StatusNoContent)
	assertField(t, preview()[passportType], "document_number", "")
}
