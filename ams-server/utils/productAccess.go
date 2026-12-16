package utils

import (
	"context"
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
)

const (
	ProductAMS     = "AMS"
	ProductHRAdmin = "HR_ADMIN"
)

func SupportsProductRole(product, role string) bool {
	switch product {
	case ProductAMS:
		return role == "ADMIN" || role == "USER" || role == "CLIENT"
	case ProductHRAdmin:
		return role == "ADMIN" || role == "USER" || role == "VIEWER"
	default:
		return false
	}
}

// Super Admin authority belongs to the account. Other roles belong to its assignment.
func AccountProduct(ctx context.Context, queries *db.Queries, id uuid.UUID, accountRole string) (db.ProductAccess, error) {
	if accountRole == "SUPER_ADMIN" {
		return db.ProductAccess{}, nil
	}
	rows, err := queries.GetProductAccessForUser(ctx, id)
	if err != nil {
		return db.ProductAccess{}, err
	}
	if len(rows) != 1 || !SupportsProductRole(rows[0].ProductKey, rows[0].ProductRole) {
		return db.ProductAccess{}, pgx.ErrNoRows
	}
	return rows[0], nil
}

func ReportAccountAccessFailure(c *gin.Context, status string, product db.ProductAccess, err error) bool {
	switch {
	case status == "SUSPENDED":
		ClearAccessTokenCookie(c)
		c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "Your account is suspended.", "code": "ACCOUNT_SUSPENDED"})
	case errors.Is(err, pgx.ErrNoRows):
		ClearAccessTokenCookie(c)
		c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "Your product access is unavailable.", "code": "PRODUCT_ACCESS_LOST"})
	case err != nil:
		c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"error": "failed to validate product access"})
	case product.ProductKey != "" && product.Status != "ACTIVE":
		name := "Asset Management"
		if product.ProductKey == ProductHRAdmin {
			name = "HR/Admin"
		}
		reason := "revoked"
		if product.Status == "SUSPENDED" {
			reason = "suspended"
		}
		ClearAccessTokenCookie(c)
		c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "Your " + name + " access has been " + reason + ".", "code": "PRODUCT_ACCESS_LOST"})
	default:
		return false
	}
	return true
}
