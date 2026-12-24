package main_test

import (
	"context"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/maisarasherif/asset-management-system/ams-server/routes"
	"github.com/maisarasherif/asset-management-system/ams-server/utils"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"github.com/riverqueue/river/rivermigrate"
)

func seedRecoveryLink(t *testing.T, h *integrationHarness, id uuid.UUID) string {
	t.Helper()
	raw := uuid.NewString()
	if _, err := h.pool.Exec(context.Background(), "INSERT INTO password_reset_tokens (user_id, token_hash) VALUES ($1, $2)", id, utils.PasswordResetTokenHash(raw)); err != nil {
		t.Fatal(err)
	}
	return raw
}

func TestPasswordRecoveryUnavailableLinkCheck(t *testing.T) {
	h := setupIntegrationTest(t)
	user := createIntegrationUser(t, h.pool, "Reset", "Account", "expired-link@example.com", "Recovery-Password123!", "USER")
	expired := seedRecoveryLink(t, h, user.UserID)
	if _, err := h.pool.Exec(context.Background(), "UPDATE password_reset_tokens SET expires_at = now() - interval '1 minute' WHERE user_id = $1", user.UserID); err != nil {
		t.Fatal(err)
	}
	for _, token := range []string{"", uuid.NewString(), expired} {
		body := decodeObject(t, performJSONRequest(t, h.router, "", http.MethodPost, "/v1/reset-password/check", map[string]string{"token": token}, http.StatusBadRequest))
		assertField(t, body, "code", "RESET_LINK_INVALID")
	}
}

func TestPasswordRecoveryCredentialChanges(t *testing.T) {
	for _, change := range []string{"email", "admin password", "own password"} {
		t.Run(change, func(t *testing.T) {
			h := setupIntegrationTest(t)
			email, password := "recovery@example.com", "Original-Password123!"
			user := createIntegrationUser(t, h.pool, "Reset", "Account", email, password, "USER")
			token := integrationTokenForUser(t, h.pool, user)
			oldLink := seedRecoveryLink(t, h, user.UserID)
			checkPath := "/v1/reset-password/check"
			performJSONRequest(t, h.router, "", http.MethodPost, checkPath, map[string]string{"token": oldLink}, http.StatusNoContent)
			target := "/v1/user/" + user.UserID.String()
			switch change {
			case "email":
				email = "corrected@example.com"
				performJSONRequest(t, h.router, h.adminToken, http.MethodPatch, target, map[string]string{"email": email}, http.StatusOK)
			case "admin password":
				password = "Changed-Password123!"
				performJSONRequest(t, h.router, h.adminToken, http.MethodPut, target+"/password", map[string]string{"new_password": password}, http.StatusOK)
			case "own password":
				nextPassword := "Changed-Password123!"
				performJSONRequest(t, h.router, token, http.MethodPut, "/v1/account/password", map[string]string{"current_password": password, "new_password": nextPassword}, http.StatusOK)
				password = nextPassword
			}
			performJSONRequest(t, h.router, token, http.MethodGet, "/v1/session", nil, http.StatusUnauthorized)
			invalid := decodeObject(t, performJSONRequest(t, h.router, "", http.MethodPost, checkPath, map[string]string{"token": oldLink}, http.StatusBadRequest))
			assertField(t, invalid, "code", "RESET_LINK_INVALID")
			reset := map[string]string{"token": oldLink, "new_password": "Recovery-Password123!"}
			performJSONRequest(t, h.router, "", http.MethodPost, "/v1/reset-password", reset, http.StatusBadRequest)
			performJSONRequest(t, h.router, "", http.MethodPost, "/v1/login", map[string]string{"email": email, "password": password}, http.StatusOK)
			reset["token"] = seedRecoveryLink(t, h, user.UserID)
			performJSONRequest(t, h.router, "", http.MethodPost, checkPath, map[string]string{"token": reset["token"]}, http.StatusNoContent)
			performJSONRequest(t, h.router, "", http.MethodPost, "/v1/reset-password", reset, http.StatusOK)
			performJSONRequest(t, h.router, "", http.MethodPost, checkPath, map[string]string{"token": reset["token"]}, http.StatusBadRequest)
			performJSONRequest(t, h.router, "", http.MethodPost, "/v1/reset-password", reset, http.StatusBadRequest)
			performJSONRequest(t, h.router, "", http.MethodPost, "/v1/login", map[string]string{"email": email, "password": reset["new_password"]}, http.StatusOK)
		})
	}
}

func TestPasswordRecoveryConcurrentAdminReset(t *testing.T) {
	h := setupIntegrationTest(t)
	const email = "recovery-race@example.com"
	const adminPassword = "Admin-Password123!"
	user := createIntegrationUser(t, h.pool, "Reset", "Account", email, "Original-Password123!", "USER")
	link := seedRecoveryLink(t, h, user.UserID)
	start, result := make(chan struct{}), make(chan int, 1)
	go func() {
		<-start
		req := httptest.NewRequest(http.MethodPost, "/v1/reset-password", strings.NewReader(`{"token":"`+link+`","new_password":"Linked-Password123!"}`))
		req.Header.Set("Content-Type", "application/json")
		recorder := httptest.NewRecorder()
		h.router.ServeHTTP(recorder, req)
		result <- recorder.Code
	}()
	close(start)
	performJSONRequest(t, h.router, h.adminToken, http.MethodPut, "/v1/user/"+user.UserID.String()+"/password", map[string]string{"new_password": adminPassword}, http.StatusOK)
	if status := <-result; status != http.StatusOK && status != http.StatusBadRequest {
		t.Fatalf("unexpected concurrent redemption status %d", status)
	}
	performJSONRequest(t, h.router, "", http.MethodPost, "/v1/login", map[string]string{"email": email, "password": adminPassword}, http.StatusOK)
	performJSONRequest(t, h.router, "", http.MethodPost, "/v1/reset-password", map[string]string{"token": link, "new_password": "Retry-Password123!"}, http.StatusBadRequest)
}

func TestPasswordRecoveryOverlappingRequestsLeaveOnlyNewestLink(t *testing.T) {
	h := setupIntegrationTest(t)
	t.Setenv("RESET_EMAIL_JOB_ENCRYPTION_KEY", base64.StdEncoding.EncodeToString(make([]byte, 32)))
	email := "reset-overlap-" + uuid.NewString() + "@example.com"
	user := createIntegrationUser(t, h.pool, "Reset", "Overlap", email, "Original-Password123!", "USER")
	driver := riverpgxv5.New(h.pool)
	migrator, err := rivermigrate.New(driver, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := migrator.Migrate(context.Background(), rivermigrate.DirectionUp, nil); err != nil {
		t.Fatal(err)
	}
	// Queue real jobs without running the email worker.
	client, err := river.NewClient(driver, &river.Config{})
	if err != nil {
		t.Fatal(err)
	}
	h.router = gin.New()
	routes.SetupUnprotectedRoutesWithRiver(h.router, h.pool, client)

	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	if _, err := tx.Exec(ctx, "SELECT user_id FROM users WHERE user_id = $1 FOR UPDATE", user.UserID); err != nil {
		t.Fatal(err)
	}
	responses := make(chan int, 2)
	for range 2 {
		go func() {
			req := httptest.NewRequestWithContext(ctx, http.MethodPost, "/v1/forgot-password",
				strings.NewReader(`{"email":"`+email+`"}`))
			req.Header.Set("Content-Type", "application/json")
			res := httptest.NewRecorder()
			h.router.ServeHTTP(res, req)
			responses <- res.Code
		}()
	}
	// Release the lock only after both requests have reached issuance.
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for {
		var waiting int
		if err := h.pool.QueryRow(ctx, `SELECT count(*) FROM pg_stat_activity
			WHERE datname = current_database() AND wait_event_type = 'Lock'
			AND query LIKE 'SELECT email, password FROM users WHERE user_id = % FOR UPDATE'`).Scan(&waiting); err != nil {
			t.Fatalf("waiting for both reset requests to block: %v", err)
		}
		if waiting == 2 {
			break
		}
		select {
		case status := <-responses:
			t.Fatalf("reset request returned HTTP %d before both requests reached issuance", status)
		case <-ctx.Done():
			t.Fatal("both reset requests did not reach issuance")
		case <-ticker.C:
		}
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		select {
		case status := <-responses:
			if status != http.StatusOK {
				t.Fatalf("reset request returned HTTP %d, want 200", status)
			}
		case <-ctx.Done():
			t.Fatal("reset requests did not finish after releasing the account lock")
		}
	}

	rows, err := h.pool.Query(ctx, `SELECT args->>'payload_encrypted', args->>'payload_nonce'
		FROM river_job WHERE kind = $1 AND args->>'to_address' = $2 ORDER BY id`, utils.PasswordResetEmailKind, email)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var tokens []string
	for rows.Next() {
		var encrypted, nonce string
		if err := rows.Scan(&encrypted, &nonce); err != nil {
			t.Fatal(err)
		}
		payload, err := utils.DecryptPasswordResetPayload(encrypted, nonce)
		if err != nil {
			t.Fatal(err)
		}
		link, err := url.Parse(payload.ResetURL)
		if err != nil || link.Query().Get("token") == "" {
			t.Fatal("queued recovery email did not contain a reset token")
		}
		tokens = append(tokens, link.Query().Get("token"))
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if len(tokens) != 2 {
		t.Fatalf("got %d queued reset links, want 2", len(tokens))
	}
	const nextPassword = "Changed-Password123!"
	for i, want := range []int{http.StatusBadRequest, http.StatusOK} {
		performJSONRequest(t, h.router, "", http.MethodPost, "/v1/reset-password",
			map[string]string{"token": tokens[i], "new_password": nextPassword}, want)
	}
}
