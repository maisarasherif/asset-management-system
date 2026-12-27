package main_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"strings"
	"testing"

	"github.com/google/uuid"
)

const hrUsersPath = "/v1/hr-admin/users"

func productUserInput(email, role string) map[string]any {
	return map[string]any{
		"first_name": "Test", "last_name": "Account", "email": email,
		"role": role, "password": "product-management-password", "status": "ACTIVE",
	}
}

func createProductUser(t *testing.T, h *integrationHarness, token, path, email, role string) string {
	t.Helper()
	user := decodeObject(t, performJSONRequest(t, h.router, token, http.MethodPost, path, productUserInput(email, role), http.StatusCreated))
	assertField(t, user, "role", role)
	return stringField(t, user, "user_id")
}

func loginProductUser(t *testing.T, h *integrationHarness, email, product string) string {
	t.Helper()
	session := decodeObject(t, performJSONRequest(t, h.router, "", http.MethodPost, "/v1/login", map[string]string{
		"email": email, "password": "product-management-password",
	}, http.StatusOK))
	assertField(t, session, "product_key", product)
	return stringField(t, session, "token")
}

func TestProductUserManagementSessionProducts(t *testing.T) {
	h := setupIntegrationTest(t)
	for _, tc := range []struct {
		name, product, role string
		managed             []any
	}{
		{"HR administrator", "HR_ADMIN", "ADMIN", []any{"USER", "VIEWER"}},
		{"HR viewer", "HR_ADMIN", "VIEWER", []any{}},
		{"AMS administrator", "AMS", "ADMIN", []any{"USER", "CLIENT"}},
		{"AMS client", "AMS", "CLIENT", []any{}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			path := "/v1/user"
			if tc.product == "HR_ADMIN" {
				path = hrUsersPath
			}
			email := "session-" + uuid.NewString() + "@example.com"
			createProductUser(t, h, h.adminToken, path, email, tc.role)
			signIn := decodeObject(t, performJSONRequest(t, h.router, "", http.MethodPost, "/v1/login", map[string]string{
				"email": email, "password": "product-management-password",
			}, http.StatusOK))
			token := stringField(t, signIn, "token")
			assertField(t, signIn, "product_key", tc.product)
			products, ok := signIn["products"].([]any)
			if !ok || len(products) != 1 {
				t.Fatalf("expected one active product, got %v", signIn["products"])
			}
			product := products[0].(map[string]any)
			assertField(t, product, "product_key", tc.product)
			assertField(t, product, "product_role", tc.role)
			assertField(t, product, "manageable_user_roles", tc.managed)
			assertField(t, product, "can_change_product_access", false)
			for _, endpoint := range []string{"/v1/session", "/v1/platform/products"} {
				response := decodeObject(t, performJSONRequest(t, h.router, token, http.MethodGet, endpoint, nil, http.StatusOK))
				if !reflect.DeepEqual(response["products"], products) {
					t.Fatalf("%s returned a different product projection: %v", endpoint, response["products"])
				}
			}
		})
	}
	session := decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodGet, "/v1/session", nil, http.StatusOK))
	assertField(t, session, "role", "SUPER_ADMIN")
	products, ok := session["products"].([]any)
	if !ok || len(products) != 2 {
		t.Fatalf("expected both products for a platform administrator, got %v", session["products"])
	}
	wantRoles := map[string][]any{
		"AMS": {"USER", "CLIENT", "ADMIN", "SUPER_ADMIN"}, "HR_ADMIN": {"USER", "VIEWER", "ADMIN"},
	}
	for _, entry := range products {
		product := entry.(map[string]any)
		assertField(t, product, "product_role", "ADMIN")
		assertField(t, product, "can_change_product_access", true)
		assertField(t, product, "manageable_user_roles", wantRoles[stringField(t, product, "product_key")])
	}
}

func TestProductUserManagementIsolation(t *testing.T) {
	h := setupIntegrationTest(t)
	hrAdminEmail, amsAdminEmail := "hr-product-admin@example.com", "ams-product-admin@example.com"
	hrAdminID := createProductUser(t, h, h.adminToken, hrUsersPath, hrAdminEmail, "ADMIN")
	amsAdminID := createProductUser(t, h, h.adminToken, "/v1/user", amsAdminEmail, "ADMIN")
	hrAdmin := loginProductUser(t, h, hrAdminEmail, "HR_ADMIN")
	amsAdmin := loginProductUser(t, h, amsAdminEmail, "AMS")

	const hrEmail = "hr-managed-account@example.com"
	hrUserID := createProductUser(t, h, hrAdmin, hrUsersPath, hrEmail, "USER")
	hrUser := loginProductUser(t, h, hrEmail, "HR_ADMIN")
	amsUserID := createProductUser(t, h, amsAdmin, "/v1/user", "ams-managed-account@example.com", "CLIENT")

	for _, tc := range []struct{ token, own, other, ownPath, otherPath string }{
		{hrAdmin, hrUserID, amsUserID, hrUsersPath, "/v1/user"},
		{amsAdmin, amsUserID, hrUserID, "/v1/user", hrUsersPath},
	} {
		performJSONRequest(t, h.router, tc.token, http.MethodGet, tc.ownPath+"/"+tc.own, nil, http.StatusOK)
		performJSONRequest(t, h.router, tc.token, http.MethodGet, tc.ownPath+"/"+tc.other, nil, http.StatusNotFound)
		performJSONRequest(t, h.router, tc.token, http.MethodPatch, tc.ownPath+"/"+tc.other, map[string]string{"status": "SUSPENDED"}, http.StatusNotFound)
		performJSONRequest(t, h.router, tc.token, http.MethodDelete, tc.ownPath+"/"+tc.other, nil, http.StatusNotFound)
		performJSONRequest(t, h.router, tc.token, http.MethodGet, tc.otherPath+"/"+tc.other, nil, http.StatusForbidden)
		performJSONRequest(t, h.router, tc.token, http.MethodPost, tc.ownPath, productUserInput("blocked-product-admin@example.com", "ADMIN"), http.StatusForbidden)
		performJSONRequest(t, h.router, tc.token, http.MethodPatch, tc.ownPath+"/"+tc.own, map[string]string{"role": "ADMIN"}, http.StatusForbidden)
	}

	for _, entry := range []struct{ token, path, search string }{
		{amsAdmin, "/v1/users", hrEmail},
		{hrAdmin, hrUsersPath, amsAdminEmail},
		{amsAdmin, "/v1/user-management-audit-logs", hrEmail},
		{hrAdmin, "/v1/hr-admin/user-management-audit-logs", amsAdminEmail},
		{hrAdmin, hrUsersPath, "ams-managed-account"},
	} {
		result := decodeObject(t, performJSONRequest(t, h.router, entry.token, http.MethodGet, entry.path+"?search="+entry.search, nil, http.StatusOK))
		assertField(t, result["meta"].(map[string]any), "total", float64(0))
	}
	// Even a pre-existing project grant cannot make an HR account an AMS client.
	performJSONRequest(t, h.router, hrUser, http.MethodGet, "/v1/client/assets", nil, http.StatusForbidden)
	performJSONRequest(t, h.router, hrUser, http.MethodGet, "/v1/maintenance/technicians", nil, http.StatusForbidden)
	performJSONRequest(t, h.router, hrUser, http.MethodGet, hrUsersPath, nil, http.StatusForbidden)
	performJSONRequest(t, h.router, amsAdmin, http.MethodGet, "/v1/hr-admin/overview", nil, http.StatusForbidden)
	performJSONRequest(t, h.router, hrAdmin, http.MethodGet, "/v1/assets", nil, http.StatusForbidden)
	performJSONRequest(t, h.router, hrAdmin, http.MethodPatch, hrUsersPath+"/"+hrAdminID, map[string]string{"first_name": "Changed"}, http.StatusForbidden)
	performJSONRequest(t, h.router, amsAdmin, http.MethodDelete, "/v1/user/"+amsAdminID, nil, http.StatusBadRequest)
	performJSONRequest(t, h.router, hrAdmin, http.MethodPut, hrUsersPath+"/"+hrUserID+"/password", map[string]string{"new_password": "blocked-password"}, http.StatusForbidden)
	performJSONRequest(t, h.router, hrAdmin, http.MethodPost, hrUsersPath, productUserInput(amsAdminEmail, "VIEWER"), http.StatusConflict)

	performJSONRequest(t, h.router, hrAdmin, http.MethodPatch, hrUsersPath+"/"+hrUserID, map[string]string{"role": "VIEWER"}, http.StatusOK)
	session := decodeObject(t, performJSONRequest(t, h.router, hrUser, http.MethodGet, "/v1/session", nil, http.StatusOK))
	assertField(t, session, "role", "VIEWER")
	products := session["products"].([]any)
	assertField(t, products[0].(map[string]any), "manageable_user_roles", []any{})
	deny := decodeObject(t, performJSONRequest(t, h.router, hrUser, http.MethodPost, "/v1/hr-admin/persons", map[string]string{"full_name": "Blocked"}, http.StatusForbidden))
	assertField(t, deny, "code", "PRODUCT_PERMISSION_DENIED")
	performJSONRequest(t, h.router, hrUser, http.MethodGet, "/v1/hr-admin/overview", nil, http.StatusOK)

	performJSONRequest(t, h.router, hrAdmin, http.MethodPatch, hrUsersPath+"/"+hrUserID, map[string]string{"status": "SUSPENDED"}, http.StatusOK)
	assertProductSessionEnded(t, h, hrUser, "ACCOUNT_SUSPENDED")
	performJSONRequest(t, h.router, hrAdmin, http.MethodPatch, hrUsersPath+"/"+hrUserID, map[string]string{"status": "ACTIVE"}, http.StatusOK)
	performJSONRequest(t, h.router, hrUser, http.MethodGet, "/v1/session", nil, http.StatusUnauthorized)
	hrUser = loginProductUser(t, h, hrEmail, "HR_ADMIN")

	access := decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodPost, "/v1/platform/product-access",
		map[string]string{"user_id": hrUserID, "product_key": "HR_ADMIN", "product_role": "VIEWER", "status": "SUSPENDED"}, http.StatusOK))
	assertProductSessionEnded(t, h, hrUser, "PRODUCT_ACCESS_LOST")
	performJSONRequest(t, h.router, h.adminToken, http.MethodDelete, "/v1/platform/product-access/"+stringField(t, access, "access_id"), nil, http.StatusOK)
	performJSONRequest(t, h.router, h.adminToken, http.MethodPost, "/v1/platform/product-access",
		map[string]string{"user_id": hrUserID, "product_key": "AMS", "product_role": "USER", "status": "ACTIVE"}, http.StatusConflict)
	performJSONRequest(t, h.router, hrAdmin, http.MethodDelete, hrUsersPath+"/"+hrUserID, nil, http.StatusOK)
	audit := decodeObject(t, performJSONRequest(t, h.router, hrAdmin, http.MethodGet, "/v1/hr-admin/user-management-audit-logs?search="+hrEmail, nil, http.StatusOK))
	if len(audit["data"].([]any)) < 5 {
		t.Fatalf("expected scoped HR/Admin audit history after user deletion: %#v", audit)
	}
}

func assertProductSessionEnded(t *testing.T, h *integrationHarness, token, code string) {
	t.Helper()
	request := httptest.NewRequest(http.MethodGet, "/v1/session", nil)
	request.AddCookie(&http.Cookie{Name: "ams_access_token", Value: token})
	response := httptest.NewRecorder()
	h.router.ServeHTTP(response, request)
	if response.Code != http.StatusForbidden {
		t.Fatalf("expected suspension response, got %d: %s", response.Code, response.Body)
	}
	assertField(t, decodeObject(t, response.Body.Bytes()), "code", code)
	assertAccessTokenCookieCleared(t, response)
}

func TestProductUserManagementAuditRollback(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx := context.Background()
	const email = "rollback-hr@example.com"
	id := createProductUser(t, h, h.adminToken, hrUsersPath, email, "USER")
	token := loginProductUser(t, h, email, "HR_ADMIN")
	link := seedRecoveryLink(t, h, uuid.MustParse(id))
	_, err := h.pool.Exec(ctx, `
		CREATE FUNCTION reject_product_user_audit() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN RAISE EXCEPTION 'controlled audit failure'; END $$;
		CREATE TRIGGER reject_product_user_audit BEFORE INSERT ON user_management_audit_logs
		FOR EACH ROW EXECUTE FUNCTION reject_product_user_audit();
	`)
	if err != nil {
		t.Fatal(err)
	}
	defer h.pool.Exec(ctx, "DROP TRIGGER reject_product_user_audit ON user_management_audit_logs; DROP FUNCTION reject_product_user_audit()")

	const newEmail = "rollback-hr-new@example.com"
	performJSONRequest(t, h.router, h.adminToken, http.MethodPost, hrUsersPath, productUserInput(newEmail, "VIEWER"), http.StatusInternalServerError)
	var count int
	if err := h.pool.QueryRow(ctx, "SELECT count(*) FROM users WHERE email = $1", newEmail).Scan(&count); err != nil || count != 0 {
		t.Fatalf("account creation was not rolled back: count=%d err=%v", count, err)
	}
	performJSONRequest(t, h.router, h.adminToken, http.MethodPatch, hrUsersPath+"/"+id, map[string]string{
		"status": "SUSPENDED", "role": "VIEWER",
	}, http.StatusInternalServerError)
	performJSONRequest(t, h.router, h.adminToken, http.MethodPut, hrUsersPath+"/"+id+"/password", map[string]string{"new_password": "new-password"}, http.StatusInternalServerError)
	performJSONRequest(t, h.router, h.adminToken, http.MethodPatch, hrUsersPath+"/"+id, map[string]string{"email": "rollback-edited@example.com"}, http.StatusInternalServerError)
	performJSONRequest(t, h.router, h.adminToken, http.MethodDelete, hrUsersPath+"/"+id, nil, http.StatusInternalServerError)
	session := decodeObject(t, performJSONRequest(t, h.router, token, http.MethodGet, "/v1/session", nil, http.StatusOK))
	assertField(t, session, "role", "USER")
	loginProductUser(t, h, email, "HR_ADMIN")
	performJSONRequest(t, h.router, "", http.MethodPost, "/v1/reset-password", map[string]string{"token": link, "new_password": "Still-Valid-Password123!"}, http.StatusOK)
}

func TestProductUserManagementCurrentAMSRole(t *testing.T) {
	h := setupIntegrationTest(t)
	const email = "ams-current-assignment@example.com"
	id := createProductUser(t, h, h.adminToken, "/v1/user", email, "ADMIN")
	token := loginProductUser(t, h, email, "AMS")
	performJSONRequest(t, h.router, token, http.MethodGet, "/v1/users", nil, http.StatusOK)
	grant := map[string]string{"user_id": id, "product_key": "AMS", "product_role": "CLIENT", "status": "ACTIVE"}
	performJSONRequest(t, h.router, h.adminToken, http.MethodPost, "/v1/platform/product-access", grant, http.StatusOK)
	performJSONRequest(t, h.router, token, http.MethodGet, "/v1/users", nil, http.StatusForbidden)
	performJSONRequest(t, h.router, token, http.MethodGet, "/v1/assets", nil, http.StatusForbidden)
	client := decodeObject(t, performJSONRequest(t, h.router, token, http.MethodGet, "/v1/client/assets", nil, http.StatusOK))
	assertField(t, client["meta"].(map[string]any), "total", float64(0))
	grant["product_role"] = "USER"
	performJSONRequest(t, h.router, h.adminToken, http.MethodPost, "/v1/platform/product-access", grant, http.StatusOK)
	performJSONRequest(t, h.router, token, http.MethodGet, "/v1/assets", nil, http.StatusOK)
	performJSONRequest(t, h.router, token, http.MethodGet, "/v1/client/assets", nil, http.StatusForbidden)
	performJSONRequest(t, h.router, token, http.MethodGet, "/v1/users", nil, http.StatusForbidden)
}

func TestProductUserManagementAMSAccessStatus(t *testing.T) {
	h := setupIntegrationTest(t)
	const email = "ams-access-status@example.com"
	id := createProductUser(t, h, h.adminToken, "/v1/user", email, "USER")
	token := loginProductUser(t, h, email, "AMS")
	admin := createIntegrationUserToken(t, h.pool, "AMS", "Admin", "status-admin@example.com", "status-password", "ADMIN")
	path := "/v1/user/" + id
	performJSONRequest(t, h.router, admin, http.MethodPatch, path, map[string]string{"product_status": "SUSPENDED"}, http.StatusForbidden)
	performJSONRequest(t, h.router, h.adminToken, http.MethodPatch, path, map[string]string{"product_status": "SUSPENDED"}, http.StatusOK)
	assertProductSessionEnded(t, h, token, "PRODUCT_ACCESS_LOST")
	user := decodeObject(t, performJSONRequest(t, h.router, h.adminToken, http.MethodGet, path, nil, http.StatusOK))
	assertField(t, user, "status", "ACTIVE")
	assertField(t, user, "product_status", "SUSPENDED")
	performJSONRequest(t, h.router, admin, http.MethodPatch, path, map[string]string{"product_status": "ACTIVE"}, http.StatusForbidden)
	performJSONRequest(t, h.router, h.adminToken, http.MethodPut, path, map[string]string{
		"first_name": "Test", "last_name": "Account", "email": email, "role": "USER",
		"status": "ACTIVE", "product_status": "ACTIVE",
	}, http.StatusOK)
	performJSONRequest(t, h.router, token, http.MethodGet, "/v1/session", nil, http.StatusUnauthorized)
	loginProductUser(t, h, email, "AMS")
}

func TestProductUserManagementHRAccessStatus(t *testing.T) {
	h := setupIntegrationTest(t)
	const email = "hr-access-status@example.com"
	id := createProductUser(t, h, h.adminToken, hrUsersPath, email, "VIEWER")
	token := loginProductUser(t, h, email, "HR_ADMIN")
	admin := createHRIntegrationUserToken(t, h, "access-status-admin@example.com", "ADMIN")
	path := hrUsersPath + "/" + id
	performJSONRequest(t, h.router, admin, http.MethodPatch, path, map[string]string{"product_status": "SUSPENDED"}, http.StatusForbidden)
	performJSONRequest(t, h.router, h.adminToken, http.MethodPatch, path, map[string]string{"product_status": "SUSPENDED"}, http.StatusOK)
	assertProductSessionEnded(t, h, token, "PRODUCT_ACCESS_LOST")
	performJSONRequest(t, h.router, admin, http.MethodPatch, path, map[string]string{"product_status": "ACTIVE"}, http.StatusForbidden)
	performJSONRequest(t, h.router, h.adminToken, http.MethodPut, path, map[string]string{
		"first_name": "Test", "last_name": "Account", "email": email, "role": "VIEWER",
		"status": "ACTIVE", "product_status": "ACTIVE",
	}, http.StatusOK)
	performJSONRequest(t, h.router, token, http.MethodGet, "/v1/session", nil, http.StatusUnauthorized)
	newSession := loginProductUser(t, h, email, "HR_ADMIN")
	current := decodeObject(t, performJSONRequest(t, h.router, newSession, http.MethodGet, "/v1/session", nil, http.StatusOK))
	assertField(t, current, "role", "VIEWER")
}

func TestProductUserManagementConcurrentGrant(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx := context.Background()
	user := createIntegrationUser(t, h.pool, "Legacy", "Member", "legacy-grant@example.com", "legacy-password", "USER")
	if _, err := h.pool.Exec(ctx, "DELETE FROM product_access WHERE user_id = $1", user.UserID); err != nil {
		t.Fatal(err)
	}
	start := make(chan struct{})
	results := make(chan int, 2)
	for _, product := range []string{"AMS", "HR_ADMIN"} {
		body, _ := json.Marshal(map[string]string{"user_id": user.UserID.String(), "product_key": product, "product_role": "USER", "status": "ACTIVE"})
		go func() {
			<-start
			req := httptest.NewRequest(http.MethodPost, "/v1/platform/product-access", strings.NewReader(string(body)))
			req.Header.Set("Authorization", "Bearer "+h.adminToken)
			req.Header.Set("Content-Type", "application/json")
			response := httptest.NewRecorder()
			h.router.ServeHTTP(response, req)
			results <- response.Code
		}()
	}
	close(start)
	statuses := map[int]int{}
	statuses[<-results]++
	statuses[<-results]++
	if statuses[http.StatusOK] != 1 || statuses[http.StatusConflict] != 1 {
		t.Fatalf("expected one grant and one conflict, got %v", statuses)
	}
	var product string
	if err := h.pool.QueryRow(ctx, "SELECT product_key FROM product_access WHERE user_id = $1", user.UserID).Scan(&product); err != nil {
		t.Fatal(err)
	}
	other := "AMS"
	if product == "AMS" {
		other = "HR_ADMIN"
	}
	if _, err := h.pool.Exec(ctx,
		"INSERT INTO product_access (display_id, user_id, product_key, product_role) VALUES ($1, $2, $3, 'USER')",
		uuid.NewString(), user.UserID, other,
	); err == nil {
		t.Fatal("database accepted a second product")
	}
}

func TestProductUserManagementUpgrade(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx := context.Background()
	amsID := createProductUser(t, h, h.adminToken, "/v1/user", "upgrade-ams@example.com", "CLIENT")
	hrID := createProductUser(t, h, h.adminToken, hrUsersPath, "upgrade-hr@example.com", "VIEWER")
	legacy := createIntegrationUser(t, h.pool, "Legacy", "AMS", "upgrade-legacy@example.com", "legacy-password", "USER")

	migration := func(name, direction string) string {
		t.Helper()
		contents, err := os.ReadFile("db/migrations/" + name + "." + direction + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		// Keep the upgrade and its fixtures inside the test's rollback boundary.
		return strings.TrimSuffix(strings.TrimPrefix(strings.TrimSpace(string(contents)), "BEGIN;"), "COMMIT;")
	}
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	rejectUpgrade := func(expected string) {
		t.Helper()
		attempt, err := tx.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer attempt.Rollback(ctx)
		if _, err = attempt.Exec(ctx, migration("000069_single_product_access", "up")); err == nil || !strings.Contains(err.Error(), expected) {
			t.Fatalf("expected migration to refuse %s, got %v", expected, err)
		}
	}

	// Remove the dependent view first, as a stepwise downgrade would.
	exec(migration("000081_client_visible_assets", "down"))
	exec(migration("000069_single_product_access", "down"))
	exec("DELETE FROM product_access WHERE user_id = $1", legacy.UserID)
	exec("UPDATE product_access SET status = 'SUSPENDED' WHERE user_id = $1", hrID)
	rejectUpgrade("Review unassigned accounts")
	exec("INSERT INTO product_access (display_id, user_id, product_key, product_role) VALUES ('P3-FIXTURE-01', $1, 'AMS', 'USER')", legacy.UserID)
	exec("INSERT INTO product_access (display_id, user_id, product_key, product_role) VALUES ('P3-FIXTURE-02', $1, 'AMS', 'ADMIN')", hrID)
	rejectUpgrade("product_access_one_product_per_user")
	exec("DELETE FROM product_access WHERE display_id = 'P3-FIXTURE-02'")
	exec("UPDATE product_access SET product_role = 'VIEWER' WHERE user_id = $1", amsID)
	rejectUpgrade("product_access_ams_role_check")
	exec("UPDATE product_access SET product_role = 'CLIENT' WHERE user_id = $1", amsID)
	exec(migration("000069_single_product_access", "up"))
	exec(migration("000081_client_visible_assets", "up"))

	for _, entry := range []struct{ id, product, role, status string }{
		{amsID, "AMS", "CLIENT", "ACTIVE"},
		{hrID, "HR_ADMIN", "VIEWER", "SUSPENDED"},
		{legacy.UserID.String(), "AMS", "USER", "ACTIVE"},
	} {
		var product, role, status string
		err := tx.QueryRow(ctx, "SELECT product_key, product_role, status FROM product_access WHERE user_id = $1", entry.id).Scan(&product, &role, &status)
		if err != nil || product != entry.product || role != entry.role || status != entry.status {
			t.Fatalf("upgrade changed reviewed assignment: %s/%s/%s %v", product, role, status, err)
		}
	}
}
