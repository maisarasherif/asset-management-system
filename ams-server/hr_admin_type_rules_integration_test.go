package main_test

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
)

func TestHRAdminRecordTypePreservesRenewalBehaviorInUse(t *testing.T) {
	h := setupIntegrationTest(t)
	person := createHRAdminPerson(t, h, "TYPE-RULES", "Type Rules Fixture")
	const types = "/v1/hr-admin/compliance-record-types"
	const records = "/v1/hr-admin/compliance-records"
	original := createComplianceRecordType(t, h, hrTypeRulesInput("Original training", "ONE_TIME"))
	recordID := createComplianceRecord(t, h, map[string]any{
		"subject_type": "PERSON", "subject_id": person, "record_type_id": original,
	})
	call := func(method, path string, payload any, status int) []byte {
		t.Helper()
		return performJSONRequest(t, h.router, h.adminToken, method, path, payload, status)
	}
	change := hrTypeRulesInput("Original training", "RENEWABLE")
	conflict := decodeObject(t, call(http.MethodPut, types+"/"+original, change, http.StatusConflict))
	assertField(t, conflict, "error", "This record type is in use. Create a new type to change its renewal behavior.")
	description := hrTypeRulesInput("Original training", "ONE_TIME")
	description["description"] = "Description remains editable"
	call(http.MethodPut, types+"/"+original, description, http.StatusOK)

	listed := decodeObject(t, call(http.MethodGet, types+"?record_type_id="+original, nil, http.StatusOK))
	originalType := dataArray(t, listed)[0]
	assertField(t, originalType, "in_use", true)
	assertField(t, originalType, "renewal_behavior", "ONE_TIME")
	assertField(t, originalType, "description", "Description remains editable")
	listed = decodeObject(t, call(http.MethodGet, records+"?record_type_id="+original, nil, http.StatusOK))
	originalRecord := dataArray(t, listed)[0]
	assertField(t, originalRecord, "expiry_date", nil)
	assertField(t, originalRecord, "expiry_status", "NO_EXPIRY")

	next := createComplianceRecordType(t, h, hrTypeRulesInput("Replacement training", "ONE_TIME"))
	call(http.MethodPut, types+"/"+next, hrTypeRulesInput("Replacement training", "RENEWABLE"), http.StatusOK)
	payload := map[string]any{"subject_type": "PERSON", "subject_id": person, "record_type_id": next}
	invalid := decodeObject(t, call(http.MethodPost, records, payload, http.StatusBadRequest))
	assertField(t, invalid, "error", "expiry date is required for renewable compliance record types")
	payload["expiry_date"] = time.Now().UTC().AddDate(0, 0, 7)
	renewableID := createComplianceRecord(t, h, payload)
	call(http.MethodPut, types+"/"+next, hrTypeRulesInput("Replacement training", "ONE_TIME"), http.StatusConflict)
	queue := decodeArray(t, call(http.MethodGet, "/v1/hr-admin/renewal-queue", nil, http.StatusOK))
	if len(queue) != 1 {
		t.Fatalf("expected only the new renewable record in the queue, got %v", queue)
	}
	assertField(t, queue[0], "record_id", renewableID)
	call(http.MethodPatch, records+"/"+recordID+"/archive", map[string]any{"archive_reason": "Superseded"}, http.StatusOK)
	call(http.MethodPut, types+"/"+original, change, http.StatusConflict)
}

func hrTypeRulesInput(name, mode string) map[string]any {
	return map[string]any{
		"subject_type": "PERSON", "type_name": name, "renewal_behavior": mode, "active": true,
	}
}

func TestHRAdminRecordAssignmentSerializesWithRenewalBehaviorChange(t *testing.T) {
	h := setupIntegrationTest(t)
	person := createHRAdminPerson(t, h, "TYPE-RACE", "Type Race Fixture")
	for _, changeFirst := range []bool{true, false} {
		name := "assignment first"
		if changeFirst {
			name = "rule change first"
		}
		t.Run(name, func(t *testing.T) {
			typeID := createComplianceRecordType(t, h, hrTypeRulesInput(name, "ONE_TIME"))
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			tx, err := h.pool.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback(context.Background())
			queries := db.New(tx)
			id := uuid.MustParse(typeID)
			status := make(chan int, 1)
			var queryName string
			var want int
			if changeFirst {
				if _, err := queries.GetComplianceRecordTypeForUpdate(ctx, id); err != nil {
					t.Fatal(err)
				}
				if _, err := queries.UpdateComplianceRecordType(ctx, db.UpdateComplianceRecordTypeParams{
					RecordTypeID: id, TypeName: name, SubjectType: "PERSON", Active: true,
					RenewalBehavior: "RENEWABLE", ReminderPolicyDays: []int32{},
				}); err != nil {
					t.Fatal(err)
				}
				go func() {
					status <- maintenanceStatus(h, h.adminToken, http.MethodPost, "/v1/hr-admin/compliance-records",
						map[string]any{"subject_type": "PERSON", "subject_id": person, "record_type_id": typeID})
				}()
				queryName, want = "GetComplianceRecordTypeForAssignment", http.StatusBadRequest
			} else {
				record, err := queries.CreateComplianceRecord(ctx, db.CreateComplianceRecordParams{
					SubjectType: "PERSON", SubjectID: uuid.MustParse(person), RecordTypeID: id,
				})
				if err != nil {
					t.Fatal(err)
				}
				if _, err := queries.CreateComplianceRecordVersion(ctx, db.CreateComplianceRecordVersionParams{RecordID: record.RecordID}); err != nil {
					t.Fatal(err)
				}
				go func() {
					status <- maintenanceStatus(h, h.adminToken, http.MethodPut, "/v1/hr-admin/compliance-record-types/"+typeID,
						hrTypeRulesInput(name, "RENEWABLE"))
				}()
				queryName, want = "GetComplianceRecordTypeForUpdate", http.StatusConflict
			}
			for {
				var waiting bool
				if err := h.pool.QueryRow(ctx, `SELECT EXISTS (
					SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'
					AND query LIKE '%' || $1 || '%'
				)`, queryName).Scan(&waiting); err != nil {
					t.Fatal(err)
				}
				if waiting {
					break
				}
				select {
				case code := <-status:
					t.Fatalf("request returned %d before waiting on the type", code)
				case <-time.After(10 * time.Millisecond):
				}
			}
			if err := tx.Commit(ctx); err != nil {
				t.Fatal(err)
			}
			select {
			case code := <-status:
				if code != want {
					t.Fatalf("got %d, want %d", code, want)
				}
			case <-ctx.Done():
				t.Fatal("request did not finish after the type lock was released")
			}
		})
	}
}
