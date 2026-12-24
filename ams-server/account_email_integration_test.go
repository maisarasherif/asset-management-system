package main_test

import (
	"context"
	"errors"
	"net/http"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
)

func TestAccountEmailCaseInsensitiveLogin(t *testing.T) {
	h := setupIntegrationTest(t)
	const email, password = "Case.Login@Example.com", "Integration-Password123!"
	user := createIntegrationUser(t, h.pool, "Case", "Login", email, password, "USER")
	for _, spelling := range []string{strings.ToLower(email), strings.ToUpper(email)} {
		body := decodeObject(t, performJSONRequest(t, h.router, "", http.MethodPost, "/v1/login",
			map[string]string{"email": spelling, "password": password}, http.StatusOK))
		assertField(t, body, "user_id", user.UserID.String())
		assertField(t, body, "email", email)
	}
}

func TestAccountEmailCaseInsensitiveConcurrentWrites(t *testing.T) {
	h := setupIntegrationTest(t)
	const email = "Case.Race@Example.com"
	hrAdmin := createIntegrationUser(t, h.pool, "HR", "Admin", "hr-race@example.com", "Integration-Password123!", "USER", "HR_ADMIN", "ADMIN")
	hrToken := integrationTokenForUser(t, h.pool, hrAdmin)
	start, statuses := make(chan struct{}), make(chan int, 2)
	create := func(token, path, address string) {
		<-start
		statuses <- maintenanceStatus(h, token, http.MethodPost, path, map[string]string{
			"email": address, "first_name": "Race", "last_name": "User", "role": "USER",
			"password": "Integration-Password123!", "status": "ACTIVE",
		})
	}
	go create(h.adminToken, "/v1/user", email)
	go create(hrToken, "/v1/hr-admin/users", strings.ToLower(email))
	close(start)
	first, second := <-statuses, <-statuses
	if !(first == http.StatusCreated && second == http.StatusConflict ||
		first == http.StatusConflict && second == http.StatusCreated) {
		t.Fatalf("expected one account created and one conflict, got %d and %d", first, second)
	}
}

func TestAccountEmailCaseInsensitiveMigration(t *testing.T) {
	h := setupIntegrationTest(t)
	ctx := context.Background()
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	migration := func(direction string) string {
		t.Helper()
		sql, err := os.ReadFile("db/migrations/000074_case_insensitive_account_email." + direction + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		return string(sql)
	}
	if _, err := tx.Exec(ctx, migration("down")); err != nil {
		t.Fatal(err)
	}
	queries := db.New(tx)
	duplicate := db.CreateUserParams{Email: "Legacy@Example.com", FirstName: "Legacy", LastName: "User", Password: "test", Role: "USER", Status: "ACTIVE"}
	retained, err := queries.CreateUser(ctx, duplicate)
	if err != nil {
		t.Fatal(err)
	}
	duplicate.Email = strings.ToLower(duplicate.Email)
	removed, err := queries.CreateUser(ctx, duplicate)
	if err != nil {
		t.Fatal(err)
	}
	up := migration("up")
	attempt, err := tx.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	_, err = attempt.Exec(ctx, up)
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "23505" {
		t.Fatalf("expected the upgrade to refuse case-only duplicates, got %v", err)
	}
	if err := attempt.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, "DELETE FROM users WHERE user_id = $1", removed.UserID); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, up); err != nil {
		t.Fatal(err)
	}
	account, err := queries.GetUserByEmail(ctx, duplicate.Email)
	if err != nil || account.UserID != retained.UserID || account.Email != retained.Email {
		t.Fatalf("upgrade did not preserve the retained account and stored email: %v", err)
	}
	if _, err := queries.CreateUser(ctx, duplicate); !errors.As(err, &pgErr) || pgErr.ConstraintName != "users_email_lower_key" {
		t.Fatalf("expected the new index to reject a case-only duplicate, got %v", err)
	}
}
