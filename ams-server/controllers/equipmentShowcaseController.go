package controllers

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/utils"
)

func GetEquipmentShowcaseTypes(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		rows, err := db.New(pool).ListEquipmentShowcaseTypes(c.Request.Context())
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "equipment types could not be loaded"})
			return
		}
		if rows == nil {
			rows = []db.ListEquipmentShowcaseTypesRow{}
		}
		c.JSON(http.StatusOK, rows)
	}
}

func GetEquipmentShowcaseOverview(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		filters := utils.ReadListFilters(c)
		typeID := filters.UUID("equipment_type_id")
		if !filters.Valid() {
			return
		}
		overview, err := db.New(pool).GetEquipmentShowcaseOverview(c.Request.Context(), db.GetEquipmentShowcaseOverviewParams{
			FilterType: typeID,
			AsOf:       utils.DubaiDocumentDate(time.Now()),
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "equipment overview could not be loaded"})
			return
		}
		c.JSON(http.StatusOK, overview)
	}
}
