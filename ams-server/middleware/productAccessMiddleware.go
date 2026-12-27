package middleware

import (
	"net/http"
	"slices"

	"github.com/gin-gonic/gin"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/utils"
)

// ProductAccessMiddleware runs after ActiveUserMiddleware, which loads the current assignment.
func ProductAccessMiddleware(productKey string, allowedRoles ...string) gin.HandlerFunc {
	return func(c *gin.Context) {
		accountRole := c.GetString("accountRole")
		value, _ := c.Get("productAccess")
		access, _ := value.(db.ProductAccess)
		role := utils.EffectiveProductRole(accountRole, access, productKey)
		if role == "" || !slices.Contains(allowedRoles, role) {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{
				"error": "insufficient product access", "code": "PRODUCT_PERMISSION_DENIED",
			})
			return
		}

		c.Set("productRole", role)
		if accountRole != "SUPER_ADMIN" {
			c.Set("role", role)
		}
		c.Next()
	}
}
