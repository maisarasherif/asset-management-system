package main_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/maisarasherif/asset-management-system/ams-server/utils"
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
