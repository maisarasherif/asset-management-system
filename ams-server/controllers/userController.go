package controllers

import (
	"context"
	"errors"
	"net/http"
	"os"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/dto"
	"github.com/maisarasherif/asset-management-system/ams-server/logger"
	"github.com/maisarasherif/asset-management-system/ams-server/utils"
	"golang.org/x/crypto/bcrypt"
)

func HashPassword(password string) (string, error) {
	hashPassword, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return "", err
	}
	return string(hashPassword), nil
}

func isSuperAdminRole(role string) bool {
	return role == "SUPER_ADMIN"
}

func isAdminRole(role string) bool {
	return role == "ADMIN" || role == "SUPER_ADMIN"
}

func canManageRole(requestingRole, targetRole string) bool {
	return isSuperAdminRole(requestingRole) || !isAdminRole(targetRole)
}

func stringFromContext(value any) string {
	if text, ok := value.(string); ok {
		return text
	}
	return ""
}

func normalizedUserStatus(status string) string {
	if status == "" {
		return "ACTIVE"
	}
	return status
}

func userLabel(firstName, lastName, email string) string {
	if firstName != "" || lastName != "" {
		return firstName + " " + lastName
	}
	return email
}

func actorEmailFromContext(c *gin.Context) string {
	email, exists := c.Get("email")
	if !exists {
		return ""
	}
	if value, ok := email.(string); ok {
		return value
	}
	return ""
}

func GetUsers(pool *pgxpool.Pool, product string) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		limit, offset, query := utils.ParsePagination(c)

		queries := db.New(pool)

		filters := utils.ReadListFilters(c)
		search := filters.Text("search")
		filterRole := filters.Enum("role", "SUPER_ADMIN", "ADMIN", "USER", "CLIENT", "VIEWER")
		filterStatus := filters.Enum("status", "ACTIVE", "SUSPENDED")
		if !filters.Valid() {
			return
		}

		users, err := queries.GetAllUsersPaginated(ctx, db.GetAllUsersPaginatedParams{
			ProductKey: product, SearchText: search, FilterRole: filterRole, FilterStatus: filterStatus,
			Limit:  limit,
			Offset: offset,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch users"})
			return
		}

		total, err := queries.CountUsers(ctx, db.CountUsersParams{ProductKey: product, SearchText: search, FilterRole: filterRole, FilterStatus: filterStatus})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count users"})
			return
		}

		response := make([]dto.UserResponse, len(users))
		for i, u := range users {
			response[i] = dto.UserResponse{
				UserID:        u.UserID.String(),
				FirstName:     u.FirstName,
				LastName:      u.LastName,
				Email:         u.Email,
				Role:          u.Role,
				Status:        u.Status,
				ProductStatus: u.ProductStatus,
				CreatedAt:     u.CreatedAt,
				UpdatedAt:     u.UpdatedAt,
			}
		}

		c.JSON(http.StatusOK, dto.PaginatedResponse{
			Data: response,
			Meta: utils.BuildMeta(query, total),
		})
	}
}

func GetUser(pool *pgxpool.Pool, product string) gin.HandlerFunc {
	return func(c *gin.Context) {
		userID, ok := utils.ParseUUIDParam(c, "user_id")
		if !ok {
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		queries := db.New(pool)

		user, role, productStatus, err := getManagedUser(ctx, queries, userID, product)
		if err != nil {
			writeUserError(c, err)
			return
		}

		c.JSON(http.StatusOK, dto.UserResponse{
			UserID:        user.UserID.String(),
			FirstName:     user.FirstName,
			LastName:      user.LastName,
			Email:         user.Email,
			Role:          role,
			ProductStatus: productStatus,
			Status:        user.Status,
			CreatedAt:     user.CreatedAt,
			UpdatedAt:     user.UpdatedAt,
		})
	}
}

func GetUserManagementAuditLogs(pool *pgxpool.Pool, product string) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		limit, offset, query := utils.ParsePagination(c)
		queries := db.New(pool)

		filters := utils.ReadListFilters(c)
		search := filters.Text("search")
		filterAction := filters.Text("action")
		if !filters.Valid() {
			return
		}

		logs, err := queries.GetUserManagementAuditLogsPaginated(ctx, db.GetUserManagementAuditLogsPaginatedParams{
			ProductKey: product, IncludeLegacy: product == ProductAMS && c.GetString("accountRole") == "SUPER_ADMIN",
			SearchText: search, FilterAction: filterAction,
			Limit:  limit,
			Offset: offset,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch user management audit logs"})
			return
		}

		total, err := queries.CountUserManagementAuditLogs(ctx, db.CountUserManagementAuditLogsParams{ProductKey: product, IncludeLegacy: product == ProductAMS && c.GetString("accountRole") == "SUPER_ADMIN",
			SearchText: search, FilterAction: filterAction})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count user management audit logs"})
			return
		}

		response := make([]dto.UserManagementAuditLogResponse, len(logs))
		for i, log := range logs {
			actorUserID := ""
			if log.ActorUserID != nil {
				actorUserID = log.ActorUserID.String()
			}
			targetUserID := ""
			if log.TargetUserID != nil {
				targetUserID = log.TargetUserID.String()
			}
			response[i] = dto.UserManagementAuditLogResponse{
				AuditID:          log.AuditID.String(),
				ActorUserID:      actorUserID,
				ActorEmail:       log.ActorEmail,
				Action:           log.Action,
				TargetUserID:     targetUserID,
				TargetEmail:      log.TargetEmail,
				TargetRoleBefore: log.TargetRoleBefore,
				TargetRoleAfter:  log.TargetRoleAfter,
				Details:          log.Details,
				IPAddress:        log.IpAddress,
				CreatedAt:        log.CreatedAt,
			}
		}

		c.JSON(http.StatusOK, dto.PaginatedResponse{
			Data: response,
			Meta: utils.BuildMeta(query, total),
		})
	}
}

func UpdatePassword(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		var input dto.UpdatePasswordInput
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input"})
			return
		}
		if err := validate.Struct(input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "validation failed", "details": err.Error()})
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		userID, err := utils.GetUserIdFromContext(c)
		if err != nil {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
			return
		}

		parsedUserID, err := utils.ParseUUID(userID, "user_id")
		if err != nil {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
			return
		}

		tx, err := pool.Begin(ctx)
		if err != nil {
			writeUserError(c, err)
			return
		}
		defer tx.Rollback(ctx)
		queries := db.New(tx)
		if _, err := queries.LockUserManagementAccounts(ctx, []uuid.UUID{parsedUserID}); err != nil {
			writeUserError(c, err)
			return
		}
		account, err := queries.GetUserSessionByID(ctx, parsedUserID)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			writeUserError(c, err)
			return
		}
		if account.Status != "ACTIVE" || account.Token == "" || account.Token != c.GetString("accessToken") {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "session expired. Please sign in again."})
			return
		}
		existingPassword, err := queries.GetUserPasswordByID(ctx, parsedUserID)
		if err != nil {
			writeUserError(c, err)
			return
		}

		if err = bcrypt.CompareHashAndPassword([]byte(existingPassword), []byte(input.CurrentPassword)); err != nil {
			logger.Log.Warn().
				Str("user_id", userID).
				Msg("failed password update attempt: incorrect current password")
			c.JSON(http.StatusUnauthorized, gin.H{"error": "current password is incorrect"})
			return
		}

		hashedPassword, err := HashPassword(input.NewPassword)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "hashing password failed"})
			return
		}

		_, err = queries.UpdateUserPassword(ctx, db.UpdateUserPasswordParams{
			Password: hashedPassword,
			UserID:   parsedUserID,
		})
		if err == nil {
			err = queries.UpdateUserToken(ctx, db.UpdateUserTokenParams{UserID: parsedUserID, Token: ""})
		}
		if err == nil {
			err = queries.RevokePasswordResetLinks(ctx, parsedUserID)
		}
		if err == nil {
			err = tx.Commit(ctx)
		}
		if err != nil {
			writeUserError(c, err)
			return
		}
		utils.ClearAccessTokenCookie(c)

		logger.Log.Info().
			Str("user_id", userID).
			Msg("password updated successfully")

		c.JSON(http.StatusOK, gin.H{"message": "password updated successfully"})
	}
}

func LoginUser(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		var input dto.LoginInput

		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input data"})
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		queries := db.New(pool)

		foundUser, err := queries.GetUserByEmail(ctx, input.Email)
		if err != nil {
			logger.Log.Warn().
				Str("email", input.Email).
				Str("ip", c.ClientIP()).
				Msg("failed login attempt: email not found")
			c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid email or password"})
			return
		}

		if err = bcrypt.CompareHashAndPassword([]byte(foundUser.Password), []byte(input.Password)); err != nil {
			logger.Log.Warn().
				Str("email", input.Email).
				Str("ip", c.ClientIP()).
				Msg("failed login attempt: incorrect password")
			c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid email or password"})
			return
		}
		// Account edits can happen during password verification. Recheck the
		// verified credentials and current access before writing a new session.
		tx, err := pool.Begin(ctx)
		if err != nil {
			writeUserError(c, err)
			return
		}
		defer tx.Rollback(ctx)
		queries = db.New(tx)
		if _, err = queries.LockUserManagementAccounts(ctx, []uuid.UUID{foundUser.UserID}); err != nil {
			writeUserError(c, err)
			return
		}
		current, err := queries.GetUserByEmail(ctx, input.Email)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			writeUserError(c, err)
			return
		}
		if err != nil || current.UserID != foundUser.UserID || current.Password != foundUser.Password {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "invalid email or password"})
			return
		}
		foundUser = current
		access, err := utils.AccountProduct(ctx, queries, foundUser.UserID, foundUser.Role)
		if utils.ReportAccountAccessFailure(c, foundUser.Status, access, err) {
			return
		}
		role := foundUser.Role
		if access.ProductKey != "" {
			role = access.ProductRole
		}

		token, expiresAt, err := utils.GenerateAccessToken(
			foundUser.Email,
			foundUser.FirstName,
			foundUser.LastName,
			foundUser.Role,
			foundUser.UserID.String(),
		)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to generate tokens"})
			return
		}

		if err = queries.UpdateUserToken(ctx, db.UpdateUserTokenParams{UserID: foundUser.UserID, Token: token}); err == nil {
			err = tx.Commit(ctx)
		}
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update token"})
			return
		}
		utils.SetAccessTokenCookie(c, token, expiresAt)

		logger.Log.Info().
			Str("user_id", foundUser.UserID.String()).
			Str("email", foundUser.Email).
			Str("role", foundUser.Role).
			Str("ip", c.ClientIP()).
			Msg("user logged in")

		c.JSON(http.StatusOK, dto.LoginResponse{
			UserID:                 foundUser.UserID.String(),
			FirstName:              foundUser.FirstName,
			LastName:               foundUser.LastName,
			Email:                  foundUser.Email,
			Role:                   role,
			ProductKey:             access.ProductKey,
			Status:                 foundUser.Status,
			Token:                  token,
			ExpiresAt:              expiresAt,
			CanManageUserPasswords: isSuperAdminRole(foundUser.Role),
		})

	}
}

func GetSession() gin.HandlerFunc {
	return func(c *gin.Context) {
		userID, err := utils.GetUserIdFromContext(c)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "could not identify requesting user"})
			return
		}

		email, _ := c.Get("email")
		firstName, _ := c.Get("firstName")
		lastName, _ := c.Get("lastName")
		role, err := utils.GetRoleFromContext(c)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "could not identify requesting user role"})
			return
		}
		expiresAt, ok := c.Get("expiresAt")
		if !ok {
			c.JSON(http.StatusBadRequest, gin.H{"error": "could not identify session expiry"})
			return
		}
		expiresAtTime, ok := expiresAt.(time.Time)
		if !ok {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid session expiry"})
			return
		}

		value, _ := c.Get("productAccess")
		access, _ := value.(db.ProductAccess)
		if access.ProductKey != "" {
			role = access.ProductRole
		}
		c.JSON(http.StatusOK, dto.LoginResponse{
			ProductKey:             access.ProductKey,
			UserID:                 userID,
			FirstName:              stringFromContext(firstName),
			LastName:               stringFromContext(lastName),
			Email:                  stringFromContext(email),
			Role:                   role,
			Status:                 "ACTIVE",
			ExpiresAt:              expiresAtTime,
			CanManageUserPasswords: isSuperAdminRole(role),
		})
	}
}

func LogoutUser(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		userID, err := utils.GetUserIdFromContext(c)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "could not identify requesting user"})
			return
		}

		if err = utils.UpdateAccessToken(pool, userID, ""); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to logout user"})
			return
		}

		utils.ClearAccessTokenCookie(c)
		logger.Log.Info().Str("user_id", userID).Msg("user logged out successfully")
		c.JSON(http.StatusOK, gin.H{"message": "user logged out successfully"})
	}
}

func SeedAdminUser(pool *pgxpool.Pool) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	queries := db.New(pool)

	email := os.Getenv("SEED_ADMIN_EMAIL")
	password := os.Getenv("SEED_ADMIN_PASSWORD")

	if email == "" || password == "" {
		logger.Log.Fatal().Msg("SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD must be set")
	}

	hashedPassword, err := HashPassword(password)
	if err != nil {
		logger.Log.Fatal().Err(err).Msg("failed to hash admin password")
	}

	existingUser, err := queries.GetUserByEmail(ctx, email)
	if err == nil {
		if existingUser.Email != email && existingUser.Role != "SUPER_ADMIN" {
			logger.Log.Fatal().Msg("configured super admin email matches another account when case is ignored")
		}
		if _, err := queries.UpdateUser(ctx, db.UpdateUserParams{
			UserID:    existingUser.UserID,
			FirstName: existingUser.FirstName,
			LastName:  existingUser.LastName,
			Email:     existingUser.Email,
			Role:      "SUPER_ADMIN",
			Status:    "ACTIVE",
		}); err != nil {
			logger.Log.Fatal().Err(err).Msg("failed to update seeded super admin")
		}
		if _, err := queries.UpdateUserPassword(ctx, db.UpdateUserPasswordParams{
			UserID:   existingUser.UserID,
			Password: hashedPassword,
		}); err != nil {
			logger.Log.Fatal().Err(err).Msg("failed to reset seeded super admin password")
		}
		logger.Log.Info().Str("email", email).Msg("seeded admin ensured as SUPER_ADMIN")
		return
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		logger.Log.Fatal().Err(err).Msg("failed to fetch seeded super admin")
	}

	logger.Log.Info().Msg("seeded admin not found, creating default admin")
	_, err = queries.CreateUser(ctx, db.CreateUserParams{
		FirstName: "Super",
		LastName:  "Admin",
		Email:     email,
		Password:  hashedPassword,
		Role:      "SUPER_ADMIN",
		Status:    "ACTIVE",
	})
	if err != nil {
		logger.Log.Fatal().Err(err).Msg("failed to seed admin user")
	}

	logger.Log.Info().Str("email", email).Msg("default admin created")
}
