package main_test

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/utils"
)

func TestNotificationHistoryKeepsOriginalExpiry(t *testing.T) {
	h := setupIntegrationTest(t)
	t.Setenv("ALERT_RECIPIENT_EMAIL", "")
	t.Setenv("CLICKUP_API_TOKEN", "")
	ctx := context.Background()
	queries := db.New(h.pool)
	component, testID := createComponentFixture(t, h, "Notification history equipment")
	certificate := createCertificate(t, h, certificatePayload(component, testID, -1))
	certificateID := stringField(t, certificate, "certificate_id")
	certificateDay := datePrefix(t, stringField(t, certificate, "expiry_date"))
	performJSONRequest(t, h.router, h.adminToken, http.MethodPost, "/v1/scheduler/run", nil, http.StatusOK)

	person := createHRAdminPerson(t, h, "NOTIFICATION-HISTORY", "Notification history person")
	recordType := createComplianceRecordType(t, h, map[string]any{
		"subject_type": "PERSON", "type_name": "History permit", "renewal_behavior": "RENEWABLE", "active": true,
	})
	issue := time.Now().UTC().AddDate(0, 0, -30)
	expiry := time.Now().UTC().AddDate(0, 0, -2)
	recordID := createComplianceRecord(t, h, map[string]any{
		"subject_type": "PERSON", "subject_id": person, "record_type_id": recordType, "issue_date": issue, "expiry_date": expiry,
	})
	recordDay := utils.DubaiDocumentDate(expiry)

	for _, source := range []struct{ id, kind, day string }{
		{certificateID, utils.NotificationSourceCertificateExpiry, certificateDay},
		{recordID, utils.NotificationSourceHRAdminCompliance, recordDay},
	} {
		day, err := time.Parse(time.DateOnly, source.day)
		if err != nil {
			t.Fatal(err)
		}
		for _, legacy := range []bool{false, true} {
			key := "sent-" + source.id
			original := pgtype.Date{Time: day, Valid: true}
			if legacy {
				key = "legacy-" + source.id
				original = pgtype.Date{}
			}
			delivery, err := queries.ClaimNotificationDelivery(ctx, db.ClaimNotificationDeliveryParams{
				SourceID: uuid.MustParse(source.id), SourceType: source.kind, Channel: "EMAIL", Tier: "expired",
				IdempotencyKey: key, OriginalExpiryDate: original,
			})
			if err != nil {
				t.Fatal(err)
			}
			if err := queries.MarkNotificationDeliverySent(ctx, db.MarkNotificationDeliverySentParams{DeliveryID: delivery.DeliveryID}); err != nil {
				t.Fatal(err)
			}
		}
	}
	// Publish a newer certificate expiry in the fixture without invoking document storage.
	if _, err := h.pool.Exec(ctx, "UPDATE certificates SET expiry_date = $1 WHERE certificate_id = $2", time.Now().AddDate(1, 0, 0), certificateID); err != nil {
		t.Fatal(err)
	}
	base := "/v1/hr-admin/compliance-records/" + recordID
	version := decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodGet, base+"/current-version", nil, http.StatusOK))
	performJSONRequest(t, h.router, h.adminToken, http.MethodPost, base+"/versions", map[string]any{
		"version_id": version["version_id"], "updated_at": version["updated_at"], "issue_date": issue, "expiry_date": time.Now().AddDate(1, 0, 0),
	}, http.StatusCreated)

	read := func(path string) []map[string]any {
		t.Helper()
		return dataArray(t, decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodGet, "/v1"+path+"?limit=100", nil, http.StatusOK)))
	}
	assertDate := func(rows []map[string]any, key, date string) {
		t.Helper()
		row := findByStringField(t, rows, "idempotency_key", key)
		assertField(t, row, "expiry_date", date+"T00:00:00Z")
	}
	allTasks := read("/scheduler/certificate-notifications")
	hrTasks := read("/hr-admin/scheduler/notification-tasks")
	assertDate(allTasks, "sent-"+certificateID, certificateDay)
	assertDate(allTasks, "sent-"+recordID, recordDay)
	assertDate(hrTasks, "sent-"+recordID, recordDay)
	assertField(t, findByStringField(t, allTasks, "idempotency_key", "legacy-"+certificateID), "expiry_date", nil)
	assertField(t, findByStringField(t, hrTasks, "idempotency_key", "legacy-"+recordID), "expiry_date", nil)
	assertDate(read("/scheduler/notification-failures"), "cert-expiry:"+certificateID+":"+certificateDay+":expired:EMAIL", certificateDay)
	assertDate(read("/hr-admin/scheduler/notification-failures"), "hr-admin-compliance-expiry:"+recordID+":"+recordDay+":expired:EMAIL", recordDay)
}
