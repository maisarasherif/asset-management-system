package main_test

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/maisarasherif/asset-management-system/ams-server/utils"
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

	user := createHRIntegrationUserToken(t, h, "matrix-user@example.test", "USER")
	viewer := createHRIntegrationUserToken(t, h, "matrix-viewer@example.test", "VIEWER")

	versionPath := base + "/compliance-records/" + passport
	first := decodeObject(t, performJSONRequest(t, h.router, user, http.MethodGet, versionPath+"/document-number", nil, http.StatusOK))
	versionID := stringField(t, first, "version_id")
	assertField(t, first, "document_number", nil)
	correctionPath := versionPath + "/versions/" + versionID + "/document-number"
	performJSONRequest(t, h.router, viewer, http.MethodGet, versionPath+"/document-number", nil, http.StatusForbidden)
	performJSONRequest(t, h.router, viewer, http.MethodPut, correctionPath, map[string]any{"updated_at": first["updated_at"], "document_number": "999"}, http.StatusForbidden)
	performJSONRequest(t, h.router, viewer, http.MethodGet, versionPath+"/current-version", nil, http.StatusForbidden)
	performJSONRequest(t, h.router, viewer, http.MethodPut, versionPath+"/current-version", map[string]any{}, http.StatusForbidden)
	performJSONRequest(t, h.router, user, http.MethodPut, correctionPath, map[string]any{"updated_at": first["updated_at"], "document_number": "  00012345  "}, http.StatusNoContent)
	performJSONRequest(t, h.router, user, http.MethodPut, correctionPath, map[string]any{"updated_at": first["updated_at"], "document_number": "stale"}, 409)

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
	current := decodeObject(t, performJSONRequest(t, h.router, user, http.MethodGet, versionPath+"/current-version", nil, http.StatusOK))
	renewal := map[string]any{
		"version_id": current["version_id"], "updated_at": current["updated_at"],
		"issue_date": "2026-02-01T00:00:00Z", "expiry_date": "2030-01-01T00:00:00Z",
	}
	missingNumber := decodeObject(t, performJSONRequest(t, h.router, user, http.MethodPost, versionPath+"/versions", renewal, http.StatusBadRequest))
	assertField(t, missingNumber, "error", "confirm the document number for the new version or explicitly leave it blank")
	renewal["document_number"] = "00023456"
	version := decodeObject(t, performJSONRequest(t, h.router, user, http.MethodPost, versionPath+"/versions", renewal, http.StatusCreated))
	assertField(t, version, "version_number", 2)
	assertField(t, version, "document_number", "00023456")
	performJSONRequest(t, h.router, user, http.MethodPut, correctionPath, map[string]any{"updated_at": first["updated_at"], "document_number": "STALE"}, http.StatusConflict)
	assertField(t, preview()[passportType], "document_number", "00023456")

	var oldNumber string
	if err := h.pool.QueryRow(context.Background(),
		"SELECT document_number FROM compliance_record_versions WHERE version_id = $1", versionID).Scan(&oldNumber); err != nil || oldNumber != "00012345" {
		t.Fatalf("superseded issued version did not retain its number: %q (%v)", oldNumber, err)
	}
	numberPath := versionPath + "/versions/" + stringField(t, version, "version_id") + "/document-number"
	performJSONRequest(t, h.router, user, http.MethodPut, numberPath, map[string]any{"updated_at": decodeObject(t, performJSONRequest(t, h.router, user, http.MethodGet, versionPath+"/document-number", nil, 200))["updated_at"], "document_number": ""}, http.StatusNoContent)
	assertField(t, preview()[passportType], "document_number", "")

	delete(selection, "expiry_type_ids")
	delete(selection, "number_type_ids")
	selection["record_type_ids"] = []string{passportType, contractType}
	rows = preview()
	assertField(t, rows[passportType], "expiry_date", "2030-01-01")
	assertField(t, rows[contractType], "document_number", "CONTRACT-PRIVATE")
	assertField(t, rows[contractType], "expiry_date", "2026-11-30")

	// A selected record type without a record must not supply a date to color.
	selection["person_ids"] = []string{otherPerson}
	selection["record_type_ids"] = []string{contractType}
	unrecorded := decodeArray(t, performJSONRequest(t, h.router, user, http.MethodPost,
		base+"/training-matrix/preview", selection, http.StatusOK))
	if len(unrecorded) != 1 {
		t.Fatalf("expected one person with no matching record, got %#v", unrecorded)
	}
	assertField(t, unrecorded[0], "record_type_id", "")
	assertField(t, unrecorded[0], "expiry_date", "")
}

func TestHRTrainingMatrixEditAndReminders(t *testing.T) {
	h := setupIntegrationTest(t)
	const base = "/v1/hr-admin"
	ctx := context.Background()
	personID := createHRAdminPerson(t, h, "MATRIX-EDIT-001", "Matrix Role Example")
	recordType := createComplianceRecordType(t, h, map[string]any{
		"subject_type": "PERSON", "type_name": "Matrix Renewal", "renewal_behavior": "RENEWABLE",
		"reminder_policy_days": []int{30}, "active": true,
	})
	issue := time.Now().UTC().AddDate(-1, 0, 0).Truncate(time.Second)
	expiry := time.Now().UTC().AddDate(0, 0, 28).Truncate(time.Second)
	record := createComplianceRecord(t, h, map[string]any{
		"subject_type": "PERSON", "subject_id": personID, "record_type_id": recordType,
		"issue_date": issue, "expiry_date": expiry, "document_number": "000123",
	})
	path := base + "/compliance-records/" + record + "/current-version"
	load := func() map[string]any {
		t.Helper()
		return decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodGet, path, nil, http.StatusOK))
	}
	save := func(input map[string]any, expected int) {
		t.Helper()
		performJSONRequest(t, h.router, h.adminToken, http.MethodPut, path, input, expected)
	}
	reminderCount := func() int {
		t.Helper()
		var count int
		if err := h.pool.QueryRow(ctx, "SELECT count(*) FROM notification_deliveries WHERE source_type = 'hr_admin_compliance_expiry' AND source_id = $1", record).Scan(&count); err != nil {
			t.Fatal(err)
		}
		return count
	}
	if _, err := h.pool.Exec(ctx,
		"UPDATE notification_deliveries SET status = 'SENT', sent_at = NOW() WHERE source_type = 'hr_admin_compliance_expiry' AND source_id = $1", record); err != nil {
		t.Fatal(err)
	}
	initialReminders := reminderCount()
	if initialReminders == 0 {
		t.Fatal("expected a recorded delivery to test repeat suppression")
	}

	current := load()
	originalID := stringField(t, current, "version_id")
	originalExpiry := current["expiry_date"]
	// The edit form submits the Dubai calendar day at midnight UTC.
	current["expiry_date"] = utils.DubaiDocumentDate(expiry) + "T00:00:00Z"
	current["document_number"] = "000456"
	save(current, http.StatusNoContent)
	save(current, http.StatusConflict)
	current = load()
	assertField(t, current, "version_id", originalID)
	assertField(t, current, "document_number", "000456")
	assertField(t, current, "expiry_date", originalExpiry)
	current["notes"] = "Corrected notes"
	save(current, http.StatusNoContent)
	current = load()
	assertField(t, current, "version_id", originalID)
	assertField(t, current, "notes", "Corrected notes")
	save(current, http.StatusNoContent)
	assertField(t, load(), "updated_at", current["updated_at"])
	performJSONRequest(t, h.router, h.adminToken, http.MethodPost, base+"/scheduler/run", nil, http.StatusOK)
	if got := reminderCount(); got != initialReminders {
		t.Fatalf("number and notes edits changed the reminder count: %d -> %d", initialReminders, got)
	}

	current["document_file"] = "legacy-matrix-edit-v2.pdf"
	save(current, http.StatusNoContent)
	current = load()
	if current["version_id"] == originalID {
		t.Fatal("replacing the document must retain the previous issued version")
	}
	assertField(t, current, "document_file", "legacy-matrix-edit-v2.pdf")
	performJSONRequest(t, h.router, h.adminToken, http.MethodPost, base+"/scheduler/run", nil, http.StatusOK)
	if got := reminderCount(); got != initialReminders {
		t.Fatalf("document replacement with unchanged expiry changed the reminder count: %d -> %d", initialReminders, got)
	}

	newExpiry := expiry.AddDate(0, 0, 1)
	current["expiry_date"] = newExpiry
	save(current, http.StatusNoContent)
	if got := reminderCount(); got <= initialReminders {
		t.Fatal("expected an applicable reminder for the changed expiry")
	}
	rows := decodeArray(t, performJSONRequest(t, h.router, h.adminToken, http.MethodPost, base+"/training-matrix/preview",
		map[string]any{"person_ids": []string{personID}, "record_type_ids": []string{recordType}}, http.StatusOK))
	if len(rows) != 1 {
		t.Fatalf("expected one matrix result, got %#v", rows)
	}
	assertField(t, rows[0], "role_title", "Coordinator")
	assertField(t, rows[0], "expiry_date", utils.DubaiDocumentDate(newExpiry))
	assertField(t, rows[0], "document_number", "000456")
}
