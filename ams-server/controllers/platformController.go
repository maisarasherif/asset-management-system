package controllers

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/dto"
	"github.com/maisarasherif/asset-management-system/ams-server/utils"
)

const (
	ProductAMS     = utils.ProductAMS
	ProductHRAdmin = utils.ProductHRAdmin
)

func GetPlatformProducts() gin.HandlerFunc {
	return func(c *gin.Context) {
		products := []gin.H{}
		if c.GetString("accountRole") == "SUPER_ADMIN" {
			products = append(products, productEntry(ProductAMS, "ADMIN"), productEntry(ProductHRAdmin, "ADMIN"))
		} else {
			value, _ := c.Get("productAccess")
			access := value.(db.ProductAccess)
			products = append(products, productEntry(access.ProductKey, access.ProductRole))
		}
		c.JSON(http.StatusOK, gin.H{"products": products})
	}
}

func productEntry(product, role string) gin.H {
	name := "Asset Management"
	if product == ProductHRAdmin {
		name = "HR/Admin"
	}
	return gin.H{"product_key": product, "product_name": name, "product_role": role, "status": "ACTIVE"}
}

func GetProductAccess(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		limit, offset, query := utils.ParsePagination(c)
		queries := db.New(pool)

		access, err := queries.GetProductAccessPaginated(ctx, db.GetProductAccessPaginatedParams{
			Limit:  limit,
			Offset: offset,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch product access"})
			return
		}
		total, err := queries.CountProductAccess(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count product access"})
			return
		}

		c.JSON(http.StatusOK, dto.PaginatedResponse{
			Data: access,
			Meta: utils.BuildMeta(query, total),
		})
	}
}

func UpsertProductAccess(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		var input dto.ProductAccessInput
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input"})
			return
		}
		if err := validate.Struct(input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "validation failed", "details": err.Error()})
			return
		}
		if !utils.SupportsProductRole(input.ProductKey, input.ProductRole) {
			c.JSON(http.StatusBadRequest, gin.H{"error": "role is unavailable in this product"})
			return
		}

		userID, err := utils.ParseUUID(input.UserID, "user_id")
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		tx, queries, _ := beginUserManagement(ctx, pool, c, userID, input.ProductKey, true)
		if tx == nil {
			return
		}
		defer tx.Rollback(ctx)
		user, err := queries.GetUserByID(ctx, userID)
		if err != nil {
			writeUserError(c, err)
			return
		}
		if user.Role == "SUPER_ADMIN" {
			c.JSON(http.StatusConflict, gin.H{"error": "SUPER ADMIN already has access to both products"})
			return
		}
		assignments, err := queries.GetProductAccessForUser(ctx, userID)
		if err != nil {
			writeUserError(c, err)
			return
		}
		var priorRole, priorStatus string
		if len(assignments) != 0 {
			if assignments[0].ProductKey != input.ProductKey {
				c.JSON(http.StatusConflict, gin.H{"error": "user belongs to the other product"})
				return
			}
			priorRole, priorStatus = assignments[0].ProductRole, assignments[0].Status
		}

		access, err := queries.UpsertProductAccess(ctx, db.UpsertProductAccessParams{
			UserID:      userID,
			ProductKey:  input.ProductKey,
			ProductRole: input.ProductRole,
			Status:      input.Status,
		})
		if err == nil && priorStatus == "ACTIVE" && access.Status != "ACTIVE" {
			err = queries.UpdateUserToken(ctx, db.UpdateUserTokenParams{UserID: userID, Token: ""})
		}
		if err != nil {
			writeUserError(c, err)
			return
		}
		if finishUserManagement(ctx, tx, queries, c, input.ProductKey, "UPDATE_USER", userID, user.Email, priorRole, access.ProductRole, "Set product access to "+access.Status) {
			c.JSON(http.StatusOK, access)
		}
	}
}

func DeleteProductAccess(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		accessID, ok := utils.ParseUUIDParam(c, "access_id")
		if !ok {
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		assignment, err := db.New(pool).GetProductAccessByID(ctx, accessID)
		if errors.Is(err, pgx.ErrNoRows) {
			c.JSON(http.StatusNotFound, gin.H{"error": "product access not found"})
			return
		}
		if err != nil {
			writeUserError(c, err)
			return
		}
		tx, queries, _ := beginUserManagement(ctx, pool, c, assignment.UserID, assignment.ProductKey, true)
		if tx == nil {
			return
		}
		defer tx.Rollback(ctx)
		assignment, err = queries.GetProductAccessByID(ctx, accessID)
		if errors.Is(err, pgx.ErrNoRows) {
			c.JSON(http.StatusNotFound, gin.H{"error": "product access not found"})
			return
		}
		if err != nil {
			writeUserError(c, err)
			return
		}
		if assignment.Status == "REVOKED" {
			c.JSON(http.StatusOK, gin.H{"message": "product access revoked"})
			return
		}
		user, err := queries.GetUserByID(ctx, assignment.UserID)
		if err == nil {
			_, err = queries.RevokeProductAccess(ctx, accessID)
		}
		if err == nil {
			err = queries.UpdateUserToken(ctx, db.UpdateUserTokenParams{UserID: assignment.UserID, Token: ""})
		}
		if err != nil {
			writeUserError(c, err)
			return
		}
		if finishUserManagement(ctx, tx, queries, c, assignment.ProductKey, "UPDATE_USER", assignment.UserID, user.Email, assignment.ProductRole, assignment.ProductRole, "Revoked product access") {
			c.JSON(http.StatusOK, gin.H{"message": "product access revoked"})
		}
	}
}

func actorUUID(c *gin.Context) *uuid.UUID {
	userIDRaw, err := utils.GetUserIdFromContext(c)
	if err != nil {
		return nil
	}
	userID, err := utils.ParseUUID(userIDRaw, "user_id")
	if err != nil {
		return nil
	}
	return &userID
}
