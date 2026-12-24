package controllers

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/dto"
	"github.com/maisarasherif/asset-management-system/ams-server/logger"
	"github.com/maisarasherif/asset-management-system/ams-server/utils"
)

func getManagedUser(ctx context.Context, queries *db.Queries, id uuid.UUID, product string) (db.GetUserByIDRow, string, string, error) {
	user, err := queries.GetUserByID(ctx, id)
	if err != nil {
		return user, "", "", err
	}
	if user.Role == "SUPER_ADMIN" && product == ProductAMS {
		return user, user.Role, "ACTIVE", nil
	}
	access, err := utils.AccountProduct(ctx, queries, id, user.Role)
	if err != nil {
		return user, "", "", err
	}
	if access.ProductKey != product {
		return user, "", "", pgx.ErrNoRows
	}
	return user, access.ProductRole, access.Status, nil
}

func writeUserError(c *gin.Context, err error) {
	var pgErr *pgconn.PgError
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		c.JSON(http.StatusNotFound, gin.H{"error": "user not found"})
	case errors.As(err, &pgErr) && pgErr.Code == "23505" &&
		(pgErr.ConstraintName == "users_email_key" || pgErr.ConstraintName == "users_email_lower_key"):
		c.JSON(http.StatusConflict, gin.H{"error": "email already exists"})
	default:
		logger.Log.Error().Err(err).Msg("user management operation failed")
		c.JSON(http.StatusInternalServerError, gin.H{"error": "user management operation failed"})
	}
}

// All account and product changes lock the same user rows before rechecking authority.
func beginUserManagement(ctx context.Context, pool *pgxpool.Pool, c *gin.Context, target uuid.UUID, product string, superOnly bool) (pgx.Tx, *db.Queries, string) {
	actor := actorUUID(c)
	if actor == nil {
		c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
		return nil, nil, ""
	}
	ids := []uuid.UUID{*actor}
	if target != uuid.Nil && target != *actor {
		ids = append(ids, target)
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		writeUserError(c, err)
		return nil, nil, ""
	}
	queries := db.New(tx)
	if _, err := queries.LockUserManagementAccounts(ctx, ids); err != nil {
		_ = tx.Rollback(ctx)
		writeUserError(c, err)
		return nil, nil, ""
	}
	session, err := queries.GetUserSessionByID(ctx, *actor)
	if err != nil {
		_ = tx.Rollback(ctx)
		writeUserError(c, err)
		return nil, nil, ""
	}
	access, err := utils.AccountProduct(ctx, queries, *actor, session.Role)
	if utils.ReportAccountAccessFailure(c, session.Status, access, err) {
		_ = tx.Rollback(ctx)
		return nil, nil, ""
	}
	if session.Token == "" || session.Token != c.GetString("accessToken") {
		_ = tx.Rollback(ctx)
		c.JSON(http.StatusUnauthorized, gin.H{"error": "session expired. Please sign in again."})
		return nil, nil, ""
	}
	if session.Role == "SUPER_ADMIN" {
		return tx, queries, session.Role
	}
	if superOnly || access.ProductKey != product || access.ProductRole != "ADMIN" {
		_ = tx.Rollback(ctx)
		message := "insufficient product access"
		if superOnly {
			message = "only SUPER ADMIN can change user passwords"
		}
		c.JSON(http.StatusForbidden, gin.H{"error": message, "code": "PRODUCT_PERMISSION_DENIED"})
		return nil, nil, ""
	}
	return tx, queries, access.ProductRole
}

func finishUserManagement(ctx context.Context, tx pgx.Tx, queries *db.Queries, c *gin.Context, product, action string, target uuid.UUID, email, before, after, details string) bool {
	_, err := queries.CreateUserManagementAuditLog(ctx, db.CreateUserManagementAuditLogParams{
		ActorUserID: actorUUID(c), ActorEmail: actorEmailFromContext(c), Action: action,
		TargetUserID: &target, TargetEmail: email, TargetRoleBefore: before, TargetRoleAfter: after,
		Details: details, IpAddress: c.ClientIP(), ProductKey: pgtype.Text{String: product, Valid: true},
	})
	if err == nil {
		err = tx.Commit(ctx)
	}
	if err != nil {
		writeUserError(c, err)
		return false
	}
	return true
}

func checkManagedRole(c *gin.Context, product, actorRole, role, operation string) bool {
	if !utils.SupportsProductRole(product, role) && !(product == ProductAMS && role == "SUPER_ADMIN") {
		c.JSON(http.StatusBadRequest, gin.H{"error": "role is unavailable in this product"})
		return false
	}
	if !canManageRole(actorRole, role) {
		c.JSON(http.StatusForbidden, gin.H{"error": "only SUPER ADMIN can " + operation + " admin users"})
		return false
	}
	return true
}

func accountRoleForProduct(product, role string) string {
	if product == ProductHRAdmin {
		return "USER"
	}
	return role
}

func RegisterUser(pool *pgxpool.Pool, product string) gin.HandlerFunc {
	return func(c *gin.Context) {
		var input dto.RegisterInput
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input data"})
			return
		}
		if err := validate.Struct(input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "validation failed", "details": err.Error()})
			return
		}
		password, err := HashPassword(input.Password)
		if err != nil {
			writeUserError(c, err)
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		tx, queries, actorRole := beginUserManagement(ctx, pool, c, uuid.Nil, product, false)
		if tx == nil {
			return
		}
		defer tx.Rollback(ctx)
		if !checkManagedRole(c, product, actorRole, input.Role, "create") {
			return
		}
		user, err := queries.CreateUser(ctx, db.CreateUserParams{
			FirstName: input.FirstName, LastName: input.LastName, Email: input.Email,
			Password: password, Role: accountRoleForProduct(product, input.Role), Status: normalizedUserStatus(input.Status),
		})
		if err == nil && input.Role != "SUPER_ADMIN" {
			_, err = queries.UpsertProductAccess(ctx, db.UpsertProductAccessParams{
				UserID: user.UserID, ProductKey: product, ProductRole: input.Role, Status: "ACTIVE",
			})
		}
		if err != nil {
			writeUserError(c, err)
			return
		}
		if finishUserManagement(ctx, tx, queries, c, product, "CREATE_USER", user.UserID, user.Email, "", input.Role, "Created user "+userLabel(user.FirstName, user.LastName, user.Email)+" ("+user.Status+")") {
			c.JSON(http.StatusCreated, dto.UserResponse{
				UserID: user.UserID.String(), FirstName: user.FirstName, LastName: user.LastName,
				Email: user.Email, Role: input.Role, Status: user.Status, ProductStatus: "ACTIVE",
				CreatedAt: user.CreatedAt, UpdatedAt: user.UpdatedAt,
			})
		}
	}
}

func UpdateUser(pool *pgxpool.Pool, product string) gin.HandlerFunc {
	return func(c *gin.Context) {
		var input dto.UpdateUserInput
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input"})
			return
		}
		if err := validate.Struct(input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "validation failed", "details": err.Error()})
			return
		}
		saveManagedUser(pool, c, product, dto.PatchUserInput{
			FirstName: &input.FirstName, LastName: &input.LastName, Email: &input.Email,
			Role: &input.Role, Status: &input.Status, ProductStatus: input.ProductStatus,
		})
	}
}

func PatchUser(pool *pgxpool.Pool, product string) gin.HandlerFunc {
	return func(c *gin.Context) {
		var input dto.PatchUserInput
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input"})
			return
		}
		if err := validate.Struct(input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "validation failed", "details": err.Error()})
			return
		}
		saveManagedUser(pool, c, product, input)
	}
}

func saveManagedUser(pool *pgxpool.Pool, c *gin.Context, product string, input dto.PatchUserInput) {
	id, ok := utils.ParseUUIDParam(c, "user_id")
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	tx, queries, actorRole := beginUserManagement(ctx, pool, c, id, product, false)
	if tx == nil {
		return
	}
	defer tx.Rollback(ctx)
	user, previousRole, productStatus, err := getManagedUser(ctx, queries, id, product)
	if err != nil {
		writeUserError(c, err)
		return
	}
	update := db.UpdateUserParams{
		UserID: id, FirstName: user.FirstName, LastName: user.LastName, Email: user.Email, Status: user.Status,
	}
	role := previousRole
	if input.FirstName != nil {
		update.FirstName = *input.FirstName
	}
	if input.LastName != nil {
		update.LastName = *input.LastName
	}
	if input.Email != nil {
		update.Email = *input.Email
	}
	if input.Role != nil {
		role = *input.Role
	}
	if input.Status != nil {
		update.Status = *input.Status
	}
	if !checkManagedRole(c, product, actorRole, previousRole, "manage") || !checkManagedRole(c, product, actorRole, role, "manage") {
		return
	}
	nextProductStatus := productStatus
	if input.ProductStatus != nil {
		if !isSuperAdminRole(actorRole) {
			c.JSON(http.StatusForbidden, gin.H{"error": "only SUPER ADMIN can change product access"})
			return
		}
		if previousRole == "SUPER_ADMIN" || role == "SUPER_ADMIN" {
			c.JSON(http.StatusBadRequest, gin.H{"error": "SUPER ADMIN has access to both products"})
			return
		}
		nextProductStatus = *input.ProductStatus
	}
	productStatusChanged := nextProductStatus != productStatus
	update.Role = accountRoleForProduct(product, role)
	_, err = queries.UpdateUser(ctx, update)
	if err == nil && (role != previousRole || productStatusChanged) {
		if role == "SUPER_ADMIN" {
			err = queries.DeleteProductAssignmentForUser(ctx, id)
		} else {
			_, err = queries.UpsertProductAccess(ctx, db.UpsertProductAccessParams{
				UserID: id, ProductKey: product, ProductRole: role, Status: nextProductStatus,
			})
		}
	}
	emailChanged := update.Email != user.Email
	if err == nil && (emailChanged || (update.Status == "SUSPENDED" && user.Status != update.Status) ||
		(productStatus == "ACTIVE" && productStatusChanged)) {
		err = queries.UpdateUserToken(ctx, db.UpdateUserTokenParams{UserID: id, Token: ""})
	}
	if err == nil && emailChanged {
		err = queries.RevokePasswordResetLinks(ctx, id)
	}
	if err != nil {
		writeUserError(c, err)
		return
	}
	details := "Updated user " + userLabel(update.FirstName, update.LastName, update.Email)
	if user.Status != update.Status {
		details += " (" + user.Status + " to " + update.Status + ")"
	}
	if productStatusChanged {
		details += " (product access: " + productStatus + " to " + nextProductStatus + ")"
	}
	if finishUserManagement(ctx, tx, queries, c, product, "UPDATE_USER", id, update.Email, previousRole, role, details) {
		c.JSON(http.StatusOK, gin.H{"message": "user updated successfully"})
	}
}

func DeleteUser(pool *pgxpool.Pool, product string) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, ok := utils.ParseUUIDParam(c, "user_id")
		if !ok {
			return
		}
		if actor := actorUUID(c); actor != nil && *actor == id {
			c.JSON(http.StatusBadRequest, gin.H{"error": "cannot delete your own account"})
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		tx, queries, actorRole := beginUserManagement(ctx, pool, c, id, product, false)
		if tx == nil {
			return
		}
		defer tx.Rollback(ctx)
		user, role, _, err := getManagedUser(ctx, queries, id, product)
		if err != nil {
			writeUserError(c, err)
			return
		}
		if !checkManagedRole(c, product, actorRole, role, "delete") {
			return
		}
		if _, err = queries.DeleteUser(ctx, id); err != nil {
			writeUserError(c, err)
			return
		}
		if finishUserManagement(ctx, tx, queries, c, product, "DELETE_USER", id, user.Email, role, "", "Deleted user "+userLabel(user.FirstName, user.LastName, user.Email)) {
			c.JSON(http.StatusOK, gin.H{"message": "user deleted successfully"})
		}
	}
}

func AdminUpdateUserPassword(pool *pgxpool.Pool, product string) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, ok := utils.ParseUUIDParam(c, "user_id")
		if !ok {
			return
		}
		var input dto.AdminUpdateUserPasswordInput
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input"})
			return
		}
		if err := validate.Struct(input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "validation failed", "details": err.Error()})
			return
		}
		password, err := HashPassword(input.NewPassword)
		if err != nil {
			writeUserError(c, err)
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		tx, queries, _ := beginUserManagement(ctx, pool, c, id, product, true)
		if tx == nil {
			return
		}
		defer tx.Rollback(ctx)
		user, role, _, err := getManagedUser(ctx, queries, id, product)
		if err == nil {
			_, err = queries.UpdateUserPassword(ctx, db.UpdateUserPasswordParams{UserID: id, Password: password})
		}
		if err == nil {
			err = queries.UpdateUserToken(ctx, db.UpdateUserTokenParams{UserID: id, Token: ""})
		}
		if err == nil {
			err = queries.RevokePasswordResetLinks(ctx, id)
		}
		if err != nil {
			writeUserError(c, err)
			return
		}
		if finishUserManagement(ctx, tx, queries, c, product, "RESET_PASSWORD", id, user.Email, role, role, "Password reset by SUPER ADMIN") {
			c.JSON(http.StatusOK, gin.H{"message": "password updated successfully"})
		}
	}
}
