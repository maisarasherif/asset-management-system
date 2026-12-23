package main_test

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
)

func TestReferencedCertificateTypesKeepRenewalRules(t *testing.T) {
	h := setupIntegrationTest(t)
	component, renewable := createComponentFixture(t, h, "Certificate type rules")
	call := func(method, path string, payload any, status int) map[string]any {
		t.Helper()
		return decodeObject(t, performJSONRequest(t, h.router, h.adminToken, method, path, payload, status))
	}
	oneTime := stringField(t, call(http.MethodPost, "/v1/test-type", map[string]any{
		"test_name": "Manufacturer document", "requires_renewal": false,
	}, http.StatusCreated), "test_id")
	oneTimePayload := certificatePayload(component, oneTime, 7)
	delete(oneTimePayload, "expiry_date")
	original := createCertificate(t, h, oneTimePayload)
	replacement := createCertificate(t, h, certificatePayload(component, renewable, 7))
	originalPath := "/v1/certificate/" + stringField(t, original, "certificate_id")
	replacementID := stringField(t, replacement, "certificate_id")
	replacementPath := "/v1/certificate/" + replacementID
	oneTimeEdit := certificatePayload(component, renewable, 7)
	oneTimeEdit["expected_renewal_version"] = original["renewal_version"]
	call(http.MethodPut, originalPath, oneTimeEdit, http.StatusConflict)
	call(http.MethodPatch, originalPath, map[string]any{
		"test_id": renewable, "expected_renewal_version": original["renewal_version"],
	}, http.StatusConflict)
	call(http.MethodPatch, replacementPath, map[string]any{
		"test_id": oneTime, "expected_renewal_version": replacement["renewal_version"],
	}, http.StatusConflict)
	call(http.MethodPut, "/v1/test-type/"+oneTime, map[string]any{
		"test_name": "Manufacturer document", "requires_renewal": true, "validity_duration": 12,
	}, http.StatusConflict)
	call(http.MethodPatch, "/v1/test-type/"+renewable, map[string]any{
		"requires_renewal": false,
	}, http.StatusConflict)
	call(http.MethodPatch, "/v1/test-type/"+renewable, map[string]any{
		"description": "New description",
	}, http.StatusOK)
	call(http.MethodPatch, originalPath, map[string]any{
		"maintenance_notes": "Ordinary edit", "expected_renewal_version": original["renewal_version"],
	}, http.StatusOK)

	current := call(http.MethodGet, originalPath, nil, http.StatusOK)
	assertField(t, current, "test_id", oneTime)
	assertField(t, current, "expiry_date", nil)
	assertField(t, current, "status", "VALID")
	current = call(http.MethodGet, replacementPath, nil, http.StatusOK)
	assertField(t, current, "test_id", renewable)
	assertField(t, current, "expiry_date", replacement["expiry_date"])
	var matchingInspection bool
	if err := h.pool.QueryRow(context.Background(), `SELECT EXISTS (
		SELECT 1 FROM inspection_work_orders i JOIN certificates c USING (certificate_id)
		WHERE i.certificate_id = $1 AND i.status = 'OPEN' AND i.due_date = (c.expiry_date AT TIME ZONE 'UTC')::date
	)`, replacementID).Scan(&matchingInspection); err != nil || !matchingInspection {
		t.Fatalf("expected an open inspection with the original due date: %v", err)
	}
}

func TestCertificateAssignmentSerializesWithTypeRuleChange(t *testing.T) {
	h := setupIntegrationTest(t)
	component, _ := createComponentFixture(t, h, "Certificate assignment race")
	newOneTime := func(name string) string {
		t.Helper()
		return stringField(t, decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodPost, "/v1/test-type", map[string]any{
			"test_name": name, "requires_renewal": false,
		}, http.StatusCreated)), "test_id")
	}
	for _, changeFirst := range []bool{true, false} {
		name := "assignment first"
		if changeFirst {
			name = "rule change first"
		}
		t.Run(name, func(t *testing.T) {
			testID := newOneTime(name)
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			tx, err := h.pool.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback(context.Background())
			queries := db.New(tx)
			status := make(chan int, 1)
			var queryName string
			var want int
			if changeFirst {
				typeID := uuid.MustParse(testID)
				if _, err := queries.GetTestTypeForUpdate(ctx, typeID); err != nil {
					t.Fatal(err)
				}
				months := int32(12)
				if _, err := queries.UpdateTestType(ctx, db.UpdateTestTypeParams{
					TestID: typeID, TestName: name, RequiresRenewal: true, ValidityDuration: &months,
				}); err != nil {
					t.Fatal(err)
				}
				payload := certificatePayload(component, testID, 7)
				delete(payload, "expiry_date")
				go func() { status <- maintenanceStatus(h, h.adminToken, http.MethodPost, "/v1/certificate", payload) }()
				queryName, want = "GetTestTypeForAssignment", http.StatusBadRequest
			} else {
				today := time.Now().UTC()
				if _, err := queries.CreateCertificate(ctx, db.CreateCertificateParams{
					ComponentID: uuid.MustParse(component), TestID: uuid.MustParse(testID),
					CertificateName: "Issued while catalog edit waits", IssueDate: &today, Status: "VALID",
				}); err != nil {
					t.Fatal(err)
				}
				go func() {
					status <- maintenanceStatus(h, h.adminToken, http.MethodPatch, "/v1/test-type/"+testID,
						map[string]any{"requires_renewal": true, "validity_duration": 12})
				}()
				queryName, want = "GetTestTypeForUpdate", http.StatusConflict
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
