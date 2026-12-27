package main_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	issuance "github.com/maisarasherif/asset-management-system/ams-server/certificateissuance"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/utils"
)

func TestInspectionWorkOrderCompletesOnlyOnPublishedIssuance(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx := context.Background()
	service, actor, cert, preview, documents := generatedIssuanceFixture(t, h)
	if _, err := h.pool.Exec(ctx, "UPDATE certificates SET status = 'PENDING', issue_date = NULL, expiry_date = NULL, certificate_file = '' WHERE certificate_id = $1", cert); err != nil {
		t.Fatal(err)
	}
	call := func(method, path string, data any, status int) map[string]any {
		return maintenanceJSON(t, h, h.adminToken, method, maintenanceAPI+path, data, status)
	}
	initial := call("GET", "/work-orders?type=INSPECTION", nil, 200)
	assertField(t, objectField(t, initial, "meta"), "total", 1)
	order := dataArray(t, initial)[0]
	id := stringField(t, order, "work_order_id")
	assetID := stringField(t, order, "asset_id")
	assertField(t, order, "certificate_id", cert.String())
	assertField(t, order, "status", "OPEN")
	if order["due_date"] != nil || order["assignee_id"] != nil {
		t.Fatalf("unexpected scheduling fields on an initial inspection: %v", order)
	}
	path := "/work-orders/" + id
	assertField(t, call("POST", path+"/start", nil, 200), "status", "IN_PROGRESS")
	call("POST", path+"/complete", map[string]any{"notes": "Inspection done"}, 409)
	call("POST", path+"/assign", map[string]any{"assignee_id": actor}, 409)
	call("POST", "/work-orders", map[string]any{"asset_id": assetID, "title": "Pump repair", "description": "Repair pump"}, 201)
	combined := call("GET", "/work-orders?asset_id="+assetID+"&open_only=true", nil, 200)
	assertField(t, objectField(t, combined, "meta"), "total", 2)
	filtered := call("GET", "/work-orders?asset_id="+assetID+"&type=MAINTENANCE", nil, 200)
	assertField(t, objectField(t, filtered, "meta"), "total", 1)

	input := externalInput(*preview.SignerID)
	today := time.Now().In(time.FixedZone("Dubai", 4*60*60))
	input.IssueDate = today.Format(time.DateOnly)
	input.ExpiryDate = today.AddDate(1, 0, 0).Format(time.DateOnly)
	documents.failPut = true
	if _, err := service.ApproveExternal(ctx, actor, cert, input); !errors.Is(err, issuance.ErrIssuanceFailed) {
		t.Fatalf("expected upload to fail, got %v", err)
	}
	assertField(t, call("GET", path, nil, 200), "status", "IN_PROGRESS")
	documents.failPut = false
	published, err := service.ApproveExternal(ctx, actor, cert, input)
	if err != nil {
		t.Fatal(err)
	}
	closed := call("GET", path, nil, 200)
	assertField(t, closed, "status", "COMPLETED")
	assertField(t, closed, "issuance_id", published.ID.String())
	assertField(t, objectField(t, call("GET", "/work-orders?type=INSPECTION&open_only=true", nil, 200), "meta"), "total", 0)

	due := today.AddDate(0, 0, 12).Format(time.DateOnly)
	if _, err := h.pool.Exec(ctx, "UPDATE certificates SET expiry_date = $1::text::date::timestamp AT TIME ZONE 'UTC' WHERE certificate_id = $2", due, cert); err != nil {
		t.Fatal(err)
	}
	call("POST", "/scan", nil, 200)
	followup := call("GET", "/work-orders?type=INSPECTION&open_only=true", nil, 200)
	assertField(t, objectField(t, followup, "meta"), "total", 1)
	next := dataArray(t, followup)[0]
	assertField(t, next, "due_date", due)
	if next["work_order_id"] == id {
		t.Fatal("a renewal reused the completed order")
	}
}

func TestInspectionScanCommitsDuringPublication(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	service, actor, certificate, preview, documents := generatedIssuanceFixture(t, h)
	today := utils.DubaiTime(time.Now())
	due := today.AddDate(0, 0, 2).Format(time.DateOnly)
	if _, err := h.pool.Exec(ctx, "UPDATE certificates SET expiry_date = $1::text::date::timestamp AT TIME ZONE 'UTC' WHERE certificate_id = $2", due, certificate); err != nil {
		t.Fatal(err)
	}
	// Model a Certificate that just entered the scan window without changing its approval version.
	if _, err := h.pool.Exec(ctx, "DELETE FROM inspection_work_orders WHERE certificate_id = $1", certificate); err != nil {
		t.Fatal(err)
	}

	blocker, err := h.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer blocker.Rollback(context.Background())
	blockerPID := blocker.Conn().PgConn().PID()
	actorLocked := make(chan error, 1)
	// Take the actor lock after the approval and storage steps reach the document adapter.
	documents.afterPut = func() {
		_, lockErr := db.New(blocker).LockUserManagementAccounts(ctx, []uuid.UUID{actor})
		actorLocked <- lockErr
	}
	input := externalInput(*preview.SignerID)
	input.IssueDate = today.Format(time.DateOnly)
	input.ExpiryDate = today.AddDate(0, 0, 7).Format(time.DateOnly)
	type result struct {
		issuance issuance.Issuance
		err      error
	}
	published := make(chan result, 1)
	done := make(chan struct{})
	go func() {
		defer close(done)
		row, err := service.ApproveExternal(ctx, actor, certificate, input)
		published <- result{row, err}
	}()
	t.Cleanup(func() {
		cancel()
		<-done
	})
	select {
	case lockErr := <-actorLocked:
		if lockErr != nil {
			t.Fatal(lockErr)
		}
	case finished := <-published:
		t.Fatalf("publication ended before storage: %v", finished.err)
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}

	var publicationStart time.Time
	for {
		scanErr := h.pool.QueryRow(ctx, `SELECT xact_start FROM pg_stat_activity
			WHERE $1::int = ANY(pg_blocking_pids(pid)) AND query LIKE '%LockUserManagementAccounts%'`, int32(blockerPID)).Scan(&publicationStart)
		if scanErr == nil {
			break
		}
		select {
		case finished := <-published:
			t.Fatalf("publication ended before reaching the lock: %v", finished.err)
		case <-ctx.Done():
			t.Fatalf("publication did not reach the lock: %v", scanErr)
		case <-time.After(10 * time.Millisecond):
		}
	}
	if _, err := h.pool.Exec(ctx, "SELECT refresh_inspection_work_orders($1)", certificate); err != nil {
		t.Fatal(err)
	}
	var prior uuid.UUID
	var created time.Time
	if err := h.pool.QueryRow(ctx, "SELECT work_order_id, created_at FROM inspection_work_orders WHERE certificate_id = $1", certificate).Scan(&prior, &created); err != nil {
		t.Fatal(err)
	}
	if !created.After(publicationStart) {
		t.Fatal("test must create the prior order after publication starts")
	}
	if err := blocker.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	finished := <-published
	if finished.err != nil {
		t.Fatal(finished.err)
	}
	orderPath := maintenanceAPI + "/work-orders"
	priorOrder := maintenanceJSON(t, h, h.adminToken, "GET", orderPath+"/"+prior.String(), nil, 200)
	assertField(t, priorOrder, "status", "COMPLETED")
	assertField(t, priorOrder, "issuance_id", finished.issuance.ID.String())

	openOrders := func() map[string]any {
		response := maintenanceJSON(t, h, h.adminToken, "GET", orderPath+"?type=INSPECTION&open_only=true", nil, 200)
		assertField(t, objectField(t, response, "meta"), "total", 1)
		return dataArray(t, response)[0]
	}
	next := openOrders()
	assertField(t, next, "certificate_id", certificate.String())
	assertField(t, next, "due_date", input.ExpiryDate)
	if next["work_order_id"] == prior.String() {
		t.Fatal("successor reused the prior Inspection identity")
	}
	successor := uuid.MustParse(stringField(t, next, "work_order_id"))
	var successorAfterClosure bool
	if err := h.pool.QueryRow(ctx, `SELECT successor.created_at >= prior.closed_at
		FROM inspection_work_orders prior, inspection_work_orders successor
		WHERE prior.work_order_id = $1 AND successor.work_order_id = $2`, prior, successor).Scan(&successorAfterClosure); err != nil || !successorAfterClosure {
		t.Fatalf("successor must be recorded after prior closure: %v", err)
	}
	replayed, err := service.ApproveExternal(ctx, actor, certificate, input)
	if err != nil || replayed.ID != finished.issuance.ID {
		t.Fatalf("expected replay of %s, got %s: %v", finished.issuance.ID, replayed.ID, err)
	}
	assertField(t, openOrders(), "work_order_id", next["work_order_id"])
}

func TestInspectionWaitingScanRechecksPublishedCertificate(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	service, actor, certificate, preview, documents := generatedIssuanceFixture(t, h)
	today := utils.DubaiTime(time.Now())
	due := today.AddDate(0, 0, 2).Format(time.DateOnly)
	if _, err := h.pool.Exec(ctx, "UPDATE certificates SET expiry_date = $1::text::date::timestamp AT TIME ZONE 'UTC' WHERE certificate_id = $2", due, certificate); err != nil {
		t.Fatal(err)
	}
	if _, err := h.pool.Exec(ctx, "DELETE FROM inspection_work_orders WHERE certificate_id = $1", certificate); err != nil {
		t.Fatal(err)
	}

	input := externalInput(*preview.SignerID)
	input.IssueDate = today.Format(time.DateOnly)
	input.ExpiryDate = today.AddDate(1, 0, 0).Format(time.DateOnly)
	documents.failPut = true
	failed, err := service.ApproveExternal(ctx, actor, certificate, input)
	if !errors.Is(err, issuance.ErrIssuanceFailed) {
		t.Fatalf("expected an approved issuance awaiting recovery, got %v", err)
	}
	// Exercise the publication statements directly to hold the commit while the scanner waits.
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	q := db.New(tx)
	attempt := uuid.New()
	row, err := q.ClaimCertificateIssuance(ctx, db.ClaimCertificateIssuanceParams{IssuanceID: failed.ID, AttemptID: &attempt})
	if err != nil {
		t.Fatal(err)
	}
	issueDate, expiryDate := row.IssueDate.Time, row.ExpiryDate.Time
	if n, err := q.PublishIssuedCertificate(ctx, db.PublishIssuedCertificateParams{
		CertificateID: certificate, BaseVersion: row.BaseVersion, ActorID: actor, Source: "EXTERNAL",
		SignerID: input.PersonID, OwnerKind: "COMPETENT_PERSON", FileKey: row.FileKey,
		IssueDate: &issueDate, ExpiryDate: &expiryDate, Status: "VALID",
	}); err != nil || n != 1 {
		t.Fatalf("publish Certificate: affected %d, %v", n, err)
	}
	scanned := make(chan error, 1)
	go func() {
		_, err := h.pool.Exec(ctx, "SELECT refresh_inspection_work_orders($1)", certificate)
		scanned <- err
	}()
	for {
		var waiting bool
		err := h.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM pg_stat_activity
			WHERE $1::int = ANY(pg_blocking_pids(pid)) AND query = 'SELECT refresh_inspection_work_orders($1)')`,
			int32(tx.Conn().PgConn().PID())).Scan(&waiting)
		if err != nil {
			t.Fatal(err)
		}
		if waiting {
			break
		}
		select {
		case err := <-scanned:
			t.Fatalf("scanner finished before publication unlocked the Certificate: %v", err)
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		case <-time.After(10 * time.Millisecond):
		}
	}
	if n, err := q.CompleteCertificateIssuance(ctx, db.CompleteCertificateIssuanceParams{IssuanceID: row.IssuanceID, AttemptID: &attempt}); err != nil || n != 1 {
		t.Fatalf("complete issuance: affected %d, %v", n, err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if err := <-scanned; err != nil {
		t.Fatal(err)
	}
	var count int
	if err := h.pool.QueryRow(ctx, "SELECT count(*) FROM inspection_work_orders WHERE certificate_id = $1", certificate).Scan(&count); err != nil || count != 0 {
		t.Fatalf("expected no prior order or successor for long renewal, got %d: %v", count, err)
	}
}

func TestCertificateArchiveSkipsQueuedReminders(t *testing.T) {
	h := setupIntegrationTest(t)
	t.Setenv("SMTP_HOST", "")
	disableExternalMaintenanceNotifications(t)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	_, _, certificate, _, _ := generatedIssuanceFixture(t, h)
	client, _, err := utils.StartRiver(ctx, h.pool)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		stopCtx, stopCancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer stopCancel()
		if err := client.Stop(stopCtx); err != nil {
			t.Error(err)
		}
	}()
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	delivery := utils.NotificationDeliveryParams{
		SourceType: utils.NotificationSourceCertificateExpiry, SourceID: certificate,
		Channel: utils.NotificationChannelEmail, IdempotencyKey: certificate.String() + ":email",
	}
	if queued, err := utils.EnqueueNotificationEmailTx(ctx, tx, client, delivery, utils.NotificationEmailArgs{
		ToAddress: "archive-test@example.invalid", Subject: "Certificate reminder", Body: "Archive test",
	}); err != nil || !queued {
		t.Fatalf("email was not queued: %v", err)
	}
	delivery.Channel = utils.NotificationChannelClickUp
	delivery.IdempotencyKey = certificate.String() + ":clickup"
	if queued, err := utils.EnqueueNotificationClickUpTx(ctx, tx, client, delivery, utils.NotificationClickUpArgs{
		Name: "Archived certificate reminder",
	}); err != nil || !queued {
		t.Fatalf("ClickUp task was not queued: %v", err)
	}
	// Hold the queued deliveries until after the archive commits so neither worker can dispatch early.
	maintenanceJSON(t, h, h.adminToken, "POST", "/v1/certificate/"+certificate.String()+"/archive", map[string]string{"reason": "Retired"}, 200)
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for {
		var skipped int
		err := h.pool.QueryRow(ctx, "SELECT count(*) FROM notification_deliveries WHERE source_id = $1 AND status = 'SKIPPED'", certificate).Scan(&skipped)
		if err != nil {
			t.Fatal(err)
		}
		if skipped == 2 {
			break
		}
		select {
		case <-ctx.Done():
			t.Fatal("both archived certificate reminders must be skipped")
		case <-ticker.C:
		}
	}
}

func TestInspectionScanIncludesCertificatesEnteringDueWindow(t *testing.T) {
	h := setupIntegrationTest(t)
	_, _, cert, _, _ := generatedIssuanceFixture(t, h)
	ctx := context.Background()
	// Suppress insert-time discovery to simulate a certificate that became due while AMS was offline.
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, "ALTER TABLE certificates DISABLE TRIGGER refresh_inspection_on_certificate_change"); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `UPDATE certificates SET expiry_date = now() - interval '1 day' WHERE certificate_id = $1`, cert); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "ALTER TABLE certificates ENABLE TRIGGER refresh_inspection_on_certificate_change"); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		maintenanceJSON(t, h, h.adminToken, "POST", maintenanceAPI+"/scan", nil, 200)
	}
	list := maintenanceJSON(t, h, h.adminToken, "GET", maintenanceAPI+"/work-orders?type=INSPECTION&open_only=true", nil, 200)
	assertField(t, objectField(t, list, "meta"), "total", 1)
	assertField(t, dataArray(t, list)[0], "certificate_id", cert.String())
}

func TestCertificateArchivePreservesInspectionAndBlocksUnfinishedApproval(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx := context.Background()
	service, actor, cert, preview, documents := generatedIssuanceFixture(t, h)
	path := "/v1/certificate/" + cert.String()
	call := func(method, path string, body any, want int) map[string]any {
		return maintenanceJSON(t, h, h.adminToken, method, path, body, want)
	}
	if _, err := h.pool.Exec(ctx, "UPDATE certificates SET expiry_date = NOW() + interval '14 days' WHERE certificate_id = $1", cert); err != nil {
		t.Fatal(err)
	}
	old := dataArray(t, call("GET", maintenanceAPI+"/work-orders?type=INSPECTION&open_only=true", nil, 200))[0]
	componentID := stringField(t, old, "component_id")
	assetID := stringField(t, old, "asset_id")
	component := call("GET", "/v1/component/"+componentID, nil, 200)
	otherComponent := stringField(t, call("POST", "/v1/component", map[string]any{
		"name": "Wrong archive target", "asset_id": assetID,
		"category_id": component["category_id"], "scope_category_id": component["scope_category_id"],
		"safety_critical": "NO",
	}, 201), "component_id")
	detail := call("GET", path, nil, 200)
	call("PATCH", path, map[string]any{"component_id": otherComponent, "expected_renewal_version": detail["renewal_version"]}, 409)
	call("PUT", path, map[string]any{
		"component_id": otherComponent, "certificate_name": detail["certificate_name"],
		"issuing_authority": detail["issuing_authority"], "test_id": detail["test_id"], "issue_date": detail["issue_date"],
		"expiry_date": detail["expiry_date"], "expected_renewal_version": detail["renewal_version"],
	}, 409)
	call("PATCH", path, map[string]any{
		"component_id": componentID, "maintenance_notes": "Still editable",
		"expected_renewal_version": detail["renewal_version"],
	}, 200)
	publish := externalInput(*preview.SignerID)
	today := time.Now().UTC()
	publish.IssueDate, publish.ExpiryDate = today.Format(time.DateOnly), today.AddDate(0, 0, 7).Format(time.DateOnly)
	reason := map[string]string{"reason": "Equipment was recertified"}
	stored, resume := make(chan struct{}), make(chan struct{})
	documents.afterPut = func() {
		close(stored)
		<-resume
	}
	var issued issuance.Issuance
	publication := make(chan error, 1)
	go func() {
		var err error
		issued, err = service.ApproveExternal(ctx, actor, cert, publish)
		publication <- err
	}()
	select {
	case <-stored:
	case err := <-publication:
		close(resume)
		t.Fatalf("publication finished before reaching the storage barrier: %v", err)
	case <-time.After(10 * time.Second):
		close(resume)
		t.Fatal("timed out waiting for the publication to store its document")
	}
	blockedDuringPublication := maintenanceStatus(h, h.adminToken, "POST", path+"/archive", reason)
	close(resume)
	if err := <-publication; err != nil {
		t.Fatal(err)
	}
	documents.afterPut = nil
	if blockedDuringPublication != 409 {
		t.Fatalf("archive returned %d during publication, expected 409", blockedDuringPublication)
	}
	open := dataArray(t, call("GET", maintenanceAPI+"/work-orders?type=INSPECTION&open_only=true", nil, 200))[0]
	publish = externalInput(*preview.SignerID)
	documents.failPut = true
	failed, err := service.ApproveExternal(ctx, actor, cert, publish)
	if !errors.Is(err, issuance.ErrIssuanceFailed) {
		t.Fatalf("expected failed approval, got %v", err)
	}
	blocked := call("POST", path+"/archive", reason, 409)
	assertField(t, blocked, "issuance_id", failed.ID.String())
	parentBlocked := call("DELETE", "/v1/component/"+componentID, nil, 409)
	assertField(t, parentBlocked, "issuance_id", failed.ID.String())
	documents.failDelete = true
	if _, err := service.Abandon(ctx, actor, cert, failed.ID); !errors.Is(err, issuance.ErrIssuanceCleanup) {
		t.Fatalf("expected cleanup failure, got %v", err)
	}
	assertField(t, call("POST", path+"/archive", reason, 409), "cleanup_state", "FAILED")
	documents.failDelete = false
	if _, err := service.RetryCleanup(ctx, actor, cert, failed.ID); err != nil {
		t.Fatal(err)
	}
	call("POST", path+"/archive", reason, 200)
	assertField(t, call("GET", path, nil, 200), "archive_reason", reason["reason"])
	call("DELETE", path, nil, 409)
	call("DELETE", "/v1/asset/"+assetID, nil, 409)
	call("PATCH", path, map[string]any{"maintenance_notes": "Still editable"}, 409)
	call("POST", maintenanceAPI+"/scan", nil, 200)
	assertField(t, objectField(t, call("GET", maintenanceAPI+"/work-orders?type=INSPECTION&open_only=true", nil, 200), "meta"), "total", 0)
	cancelled := call("GET", maintenanceAPI+"/work-orders/"+stringField(t, open, "work_order_id"), nil, 200)
	assertField(t, cancelled, "status", "CANCELLED")
	assertField(t, cancelled, "completion_notes", reason["reason"])
	completed := call("GET", maintenanceAPI+"/work-orders/"+stringField(t, old, "work_order_id"), nil, 200)
	assertField(t, completed, "status", "COMPLETED")
	assertField(t, completed, "issuance_id", issued.ID.String())
	assertField(t, completed, "component_id", componentID)
	if _, err := h.pool.Exec(ctx, "UPDATE components SET name = 'Renamed component' WHERE component_id = $1", componentID); err != nil {
		t.Fatal(err)
	}
	retained := call("GET", maintenanceAPI+"/work-orders/"+stringField(t, old, "work_order_id"), nil, 200)
	assertField(t, retained, "component_name", old["component_name"])
	assertField(t, call("GET", "/v1/asset/"+assetID+"/certificate-summary", nil, 200), "certificate_count", 0)
	active := call("GET", "/v1/certificates/dashboard?asset_id="+assetID, nil, 200)
	assertField(t, objectField(t, active, "meta"), "total", 0)
	read := call("GET", "/v1/certificates/component/"+componentID, nil, 200)
	stringField(t, dataArray(t, read)[0], "archived_at")
	replacement := createCertificate(t, h, certificatePayload(otherComponent, stringField(t, detail, "test_id"), 90))
	assertField(t, replacement, "component_id", otherComponent)
	if stringField(t, replacement, "certificate_id") == cert.String() {
		t.Fatal("replacement must have its own certificate ID")
	}
	assertField(t, call("GET", path, nil, 200), "component_id", componentID)
}

func TestCertificateArchiveWinsBeforeApprovalAndScan(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	service, actor, certificate, preview, _ := generatedIssuanceFixture(t, h)
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	q := db.New(tx)
	if _, err := q.LockCertificateForArchive(ctx, certificate); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "UPDATE certificates SET expiry_date = NOW() + interval '2 days' WHERE certificate_id = $1", certificate); err != nil {
		t.Fatal(err)
	}
	approval, scan := make(chan error, 1), make(chan error, 1)
	go func() {
		_, err := service.ApproveExternal(ctx, actor, certificate, externalInput(*preview.SignerID))
		approval <- err
	}()
	go func() {
		_, err := h.pool.Exec(ctx, "SELECT refresh_inspection_work_orders($1)", certificate)
		scan <- err
	}()
	if err := q.ArchiveCertificate(ctx, db.ArchiveCertificateParams{
		CertificateID: certificate, ActorID: &actor, Reason: pgtype.Text{String: "Archive won", Valid: true},
	}); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if err := <-approval; !errors.Is(err, issuance.ErrSigningProfileNotFound) {
		t.Fatalf("archiving must block a concurrent approval, got %v", err)
	}
	if err := <-scan; err != nil {
		t.Fatal(err)
	}
	orders := maintenanceJSON(t, h, h.adminToken, "GET", maintenanceAPI+"/work-orders?type=INSPECTION", nil, 200)
	assertField(t, objectField(t, orders, "meta"), "total", 1)
	assertField(t, dataArray(t, orders)[0], "status", "CANCELLED")
}
