package utils

import (
	"context"
	"errors"
	"net/http"
	"slices"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/dto"
)

const (
	ProductAMS     = "AMS"
	ProductHRAdmin = "HR_ADMIN"
)

func productRoles(product string) []string {
	switch product {
	case ProductAMS:
		return []string{"USER", "CLIENT", "ADMIN"}
	case ProductHRAdmin:
		return []string{"USER", "VIEWER", "ADMIN"}
	default:
		return nil
	}
}

func SupportsProductRole(product, role string) bool {
	return slices.Contains(productRoles(product), role)
}

func SupportsManagedUserRole(product, role string) bool {
	return SupportsProductRole(product, role) || (product == ProductAMS && role == "SUPER_ADMIN")
}

func CanManageUserRole(product, actorRole, targetRole string) bool {
	return SupportsManagedUserRole(product, targetRole) &&
		(actorRole == "SUPER_ADMIN" || (actorRole == "ADMIN" && targetRole != "ADMIN" && targetRole != "SUPER_ADMIN"))
}

// EffectiveProductRole describes authority inside one product. The account retains its platform role.
func EffectiveProductRole(accountRole string, access db.ProductAccess, product string) string {
	if accountRole == "SUPER_ADMIN" && (product == ProductAMS || product == ProductHRAdmin) {
		return "ADMIN"
	}
	if access.ProductKey == product && access.Status == "ACTIVE" && SupportsProductRole(product, access.ProductRole) {
		return access.ProductRole
	}
	return ""
}

// SessionRole preserves the existing role field for account and product clients.
func SessionRole(accountRole string, access db.ProductAccess) string {
	if role := EffectiveProductRole(accountRole, access, access.ProductKey); role != "" {
		return role
	}
	return accountRole
}

func SessionProducts(accountRole string, access db.ProductAccess) []dto.SessionProduct {
	products := make([]dto.SessionProduct, 0, 2)
	for _, product := range []struct{ key, name string }{{ProductAMS, "Asset Management"}, {ProductHRAdmin, "HR/Admin"}} {
		role := EffectiveProductRole(accountRole, access, product.key)
		if role == "" {
			continue
		}
		managerRole := role
		if accountRole == "SUPER_ADMIN" {
			managerRole = accountRole
		}
		managed := make([]string, 0, 4)
		for _, candidate := range append(productRoles(product.key), "SUPER_ADMIN") {
			if CanManageUserRole(product.key, managerRole, candidate) {
				managed = append(managed, candidate)
			}
		}
		products = append(products, dto.SessionProduct{
			ProductKey: product.key, ProductName: product.name, ProductRole: role, Status: "ACTIVE",
			ManageableUserRoles: managed, CanChangeProductAccess: accountRole == "SUPER_ADMIN",
		})
	}
	return products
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
