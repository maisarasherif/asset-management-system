package middleware

import (
	"net/http"
	"slices"

	"github.com/gin-gonic/gin"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
)

// ProductAccessMiddleware runs after ActiveUserMiddleware, which loads the current assignment.
func ProductAccessMiddleware(productKey string, allowedRoles ...string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.GetString("accountRole") == "SUPER_ADMIN" && slices.Contains(allowedRoles, "ADMIN") {
			c.Set("productRole", "ADMIN")
			c.Next()
			return
		}

		value, _ := c.Get("productAccess")
		access, ok := value.(db.ProductAccess)
		if !ok || access.ProductKey != productKey || !slices.Contains(allowedRoles, access.ProductRole) {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{
				"error": "insufficient product access", "code": "PRODUCT_PERMISSION_DENIED",
			})
			return
		}

		c.Set("productRole", access.ProductRole)
		c.Set("role", access.ProductRole)
		c.Next()
	}
}
