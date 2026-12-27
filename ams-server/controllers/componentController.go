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
	"github.com/maisarasherif/asset-management-system/ams-server/logger"
	"github.com/maisarasherif/asset-management-system/ams-server/utils"
)

func GetComponents(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		limit, offset, query := utils.ParsePagination(c)

		queries := db.New(pool)

		components, err := queries.GetAllComponentsPaginated(ctx, db.GetAllComponentsPaginatedParams{
			Limit:  limit,
			Offset: offset,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch components"})
			return
		}

		total, err := queries.CountComponents(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count components"})
			return
		}

		c.JSON(http.StatusOK, dto.PaginatedResponse{
			Data: components,
			Meta: utils.BuildMeta(query, total),
		})
	}
}

func GetComponent(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		componentID, ok := utils.ParseUUIDParam(c, "component_id")
		if !ok {
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		queries := db.New(pool)

		component, err := queries.GetComponentByID(ctx, componentID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "component not found"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch component"})
			return
		}

		c.JSON(http.StatusOK, component)
	}
}

func GetComponentsByAsset(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		assetID, ok := utils.ParseUUIDParam(c, "asset_id")
		if !ok {
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		limit, offset, query := utils.ParsePagination(c)

		queries := db.New(pool)

		_, err := queries.GetAssetByID(ctx, assetID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "asset not found"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch asset"})
			return
		}

		filters := utils.ReadListFilters(c)
		search := filters.Text("search")
		filterCategory := filters.UUID("category_id")
		filterKind := filters.Enum("component_kind", "NORMAL", "SELF")
		sortBy := filters.Enum("sort", "CATALOG")
		if !filters.Valid() {
			return
		}

		components, err := queries.GetComponentsByAssetIDPaginated(ctx, db.GetComponentsByAssetIDPaginatedParams{
			SearchText: search, FilterCategory: filterCategory, FilterKind: filterKind,
			SortByCatalog: sortBy == "CATALOG",
			AssetID:       assetID,
			PageLimit:     limit,
			PageOffset:    offset,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch components"})
			return
		}

		total, err := queries.CountComponentsByAssetID(ctx, db.CountComponentsByAssetIDParams{SearchText: search, FilterCategory: filterCategory, FilterKind: filterKind, AssetID: assetID})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count components"})
			return
		}

		c.JSON(http.StatusOK, dto.PaginatedResponse{
			Data: components,
			Meta: utils.BuildMeta(query, total),
		})
	}
}

func AddComponent(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		var input dto.ComponentInput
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

		tx, err := pool.Begin(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to begin component creation"})
			return
		}
		defer tx.Rollback(ctx)
		queries := db.New(tx)

		assetID, err := utils.ParseUUID(input.AssetID, "asset_id")
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}

		asset, err := queries.LockMaintenanceAsset(ctx, assetID)
		if err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "asset not found"})
			return
		}
		if asset.AssetKind == "SINGLE_EQUIPMENT" {
			c.JSON(http.StatusConflict, gin.H{"error": "single-asset equipment cannot have manual components"})
			return
		}

		categoryID, scopeCategoryID, err := resolveScopeCategoryReference(ctx, queries, input.ScopeCategoryID, input.CategoryID)
		if err != nil {
			writeScopeCategoryReferenceError(c, err)
			return
		}
		assignment, ok := readProjectAssignment(c, ctx, queries, input.ProjectAssignmentInput, nil)
		if !ok {
			return
		}
		component, err := queries.CreateComponent(ctx, db.CreateComponentParams{
			AssetID:           assetID,
			CategoryID:        &categoryID,
			ScopeCategoryID:   &scopeCategoryID,
			Name:              input.Name,
			SerialNumber:      input.SerialNumber,
			Manufacturer:      input.Manufacturer,
			Description:       input.Description,
			Location:          input.Location,
			AssignedProject:   assignment.label,
			AssignedProjectID: assignment.id,
			EquipmentType:     input.EquipmentType,
			Structure:         input.Structure,
			Model:             input.Model,
			Class:             input.Class,
			ClassCode:         input.ClassCode,
			SafetyCritical:    input.SafetyCritical,
		})
		if err != nil {
			if !maintenanceRelatedConflict(c, err, false) {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to add component"})
			}
			return
		}

		if err := tx.Commit(ctx); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to commit component creation"})
			return
		}
		c.JSON(http.StatusCreated, component)
	}
}

func UpdateComponent(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		componentID, ok := utils.ParseUUIDParam(c, "component_id")
		if !ok {
			return
		}

		var input dto.ComponentInput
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

		tx, err := pool.Begin(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to begin component update"})
			return
		}
		defer tx.Rollback(ctx)
		queries := db.New(tx)
		existing, err := lockComponentForEdit(ctx, queries, componentID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "component not found"})
			} else {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load component for update"})
			}
			return
		}
		if !checkComponentEdit(c, existing.UpdatedAt, input.UpdatedAt) {
			return
		}
		if existing.ComponentKind == "SELF" {
			c.JSON(http.StatusConflict, gin.H{"error": "equipment bridge components cannot be edited directly"})
			return
		}

		categoryID, scopeCategoryID, err := resolveScopeCategoryReference(ctx, queries, input.ScopeCategoryID, input.CategoryID)
		if err != nil {
			writeScopeCategoryReferenceError(c, err)
			return
		}

		assignment, ok := readProjectAssignment(c, ctx, queries, input.ProjectAssignmentInput, &projectAssignment{existing.AssignedProjectID, existing.AssignedProject})
		if !ok {
			return
		}
		rows, err := queries.UpdateComponent(ctx, db.UpdateComponentParams{ExpectedUpdatedAt: input.UpdatedAt,
			CategoryID:        &categoryID,
			ScopeCategoryID:   &scopeCategoryID,
			Name:              input.Name,
			SerialNumber:      input.SerialNumber,
			Manufacturer:      input.Manufacturer,
			Description:       input.Description,
			Location:          input.Location,
			AssignedProject:   assignment.label,
			AssignedProjectID: assignment.id,
			EquipmentType:     input.EquipmentType,
			Structure:         input.Structure,
			Model:             input.Model,
			Class:             input.Class,
			ClassCode:         input.ClassCode,
			SafetyCritical:    input.SafetyCritical,
			ComponentID:       componentID,
		})
		if err != nil {
			if !maintenanceRelatedConflict(c, err, false) {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update component"})
			}
			return
		}
		if rows == 0 {
			c.JSON(http.StatusConflict, gin.H{"code": "STALE_EDIT", "error": "This record has changed. Reopen it and try again."})
			return
		}

		if err := tx.Commit(ctx); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to commit component update"})
			return
		}
		c.JSON(http.StatusOK, gin.H{"message": "component updated successfully"})
	}
}

func DeleteComponent(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		componentID, ok := utils.ParseUUIDParam(c, "component_id")
		if !ok {
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		queries := db.New(pool)

		existing, err := queries.GetComponentByID(ctx, componentID)
		if err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "component not found"})
			return
		}
		if existing.ComponentKind == "SELF" {
			c.JSON(http.StatusConflict, gin.H{"error": "equipment bridge components cannot be deleted directly"})
			return
		}

		rows, err := queries.DeleteComponent(ctx, componentID)
		if err != nil {
			if !certificateLifecycleConflict(c, err) && !maintenanceRelatedConflict(c, err, true) {
				logger.Log.Error().Err(err).Str("component_id", componentID.String()).Msg("Component deletion failed")
				c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to delete component"})
			}
			return
		}
		if rows == 0 {
			c.JSON(http.StatusNotFound, gin.H{"error": "component not found"})
			return
		}

		userID, _ := utils.GetUserIdFromContext(c)
		logger.Log.Warn().
			Str("component_id", componentID.String()).
			Str("component_name", existing.Name).
			Str("asset_id", existing.AssetID.String()).
			Str("deleted_by", userID).
			Msg("component deleted")

		c.JSON(http.StatusOK, gin.H{"message": "component deleted successfully"})
	}
}

func PatchComponent(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		componentID, ok := utils.ParseUUIDParam(c, "component_id")
		if !ok {
			return
		}

		var input dto.PatchComponentInput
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

		tx, err := pool.Begin(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to begin component update"})
			return
		}
		defer tx.Rollback(ctx)
		queries := db.New(tx)

		existing, err := lockComponentForEdit(ctx, queries, componentID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "component not found"})
			} else {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load component for update"})
			}
			return
		}
		if !checkComponentEdit(c, existing.UpdatedAt, input.UpdatedAt) {
			return
		}
		if existing.ComponentKind == "SELF" {
			c.JSON(http.StatusConflict, gin.H{"error": "equipment bridge components cannot be edited directly"})
			return
		}

		name := existing.Name
		if existing.CategoryID == nil {
			c.JSON(http.StatusConflict, gin.H{"error": "component category is not editable for this component"})
			return
		}
		categoryID := *existing.CategoryID
		if existing.ScopeCategoryID == nil {
			c.JSON(http.StatusConflict, gin.H{"error": "component catalog scope is not editable for this component"})
			return
		}
		scopeCategoryID := *existing.ScopeCategoryID
		serialNumber := existing.SerialNumber
		manufacturer := existing.Manufacturer
		description := existing.Description
		location := existing.Location
		equipmentType := existing.EquipmentType
		structure := existing.Structure
		model := existing.Model
		class := existing.Class
		classCode := existing.ClassCode
		safetyCritical := existing.SafetyCritical

		if input.ScopeCategoryID != nil || input.CategoryID != nil {
			scopeCategoryValue := ""
			if input.ScopeCategoryID != nil {
				scopeCategoryValue = *input.ScopeCategoryID
			}
			categoryValue := categoryID.String()
			if input.CategoryID != nil {
				categoryValue = *input.CategoryID
			}
			parsedCategoryID, parsedScopeCategoryID, err := resolveScopeCategoryReference(ctx, queries, scopeCategoryValue, categoryValue)
			if err != nil {
				writeScopeCategoryReferenceError(c, err)
				return
			}
			categoryID = parsedCategoryID
			scopeCategoryID = parsedScopeCategoryID
		}
		if input.Name != nil {
			name = *input.Name
		}
		if input.SerialNumber != nil {
			serialNumber = *input.SerialNumber
		}
		if input.Manufacturer != nil {
			manufacturer = *input.Manufacturer
		}
		if input.Description != nil {
			description = *input.Description
		}
		if input.Location != nil {
			location = *input.Location
		}
		if input.EquipmentType != nil {
			equipmentType = *input.EquipmentType
		}
		if input.Structure != nil {
			structure = *input.Structure
		}
		if input.Model != nil {
			model = *input.Model
		}
		if input.Class != nil {
			class = *input.Class
		}
		if input.ClassCode != nil {
			classCode = *input.ClassCode
		}
		if input.SafetyCritical != nil {
			safetyCritical = *input.SafetyCritical
		}

		assignment, ok := readProjectAssignment(c, ctx, queries, input.ProjectAssignmentInput, &projectAssignment{existing.AssignedProjectID, existing.AssignedProject})
		if !ok {
			return
		}
		rows, err := queries.UpdateComponent(ctx, db.UpdateComponentParams{ExpectedUpdatedAt: input.UpdatedAt,
			CategoryID:        &categoryID,
			ScopeCategoryID:   &scopeCategoryID,
			Name:              name,
			SerialNumber:      serialNumber,
			Manufacturer:      manufacturer,
			Description:       description,
			Location:          location,
			AssignedProject:   assignment.label,
			AssignedProjectID: assignment.id,
			EquipmentType:     equipmentType,
			Structure:         structure,
			Model:             model,
			Class:             class,
			ClassCode:         classCode,
			SafetyCritical:    safetyCritical,
			ComponentID:       componentID,
		})
		if err != nil {
			if !maintenanceRelatedConflict(c, err, false) {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update component"})
			}
			return
		}
		if rows == 0 {
			c.JSON(http.StatusConflict, gin.H{"code": "STALE_EDIT", "error": "This record has changed. Reopen it and try again."})
			return
		}

		if err := tx.Commit(ctx); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to commit component update"})
			return
		}
		c.JSON(http.StatusOK, gin.H{"message": "component updated successfully"})
	}
}

// Check before validating project changes so stale forms always receive the
// same conflict. The SQL update also checks the timestamp atomically.
func checkComponentEdit(c *gin.Context, current, expected time.Time) bool {
	if expected.IsZero() {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Missing update timestamp. Reopen the form and try again."})
		return false
	}
	if !current.Equal(expected) {
		c.JSON(http.StatusConflict, gin.H{"code": "STALE_EDIT", "error": "This record has changed. Reopen it and try again."})
		return false
	}
	return true
}

func lockComponentForEdit(ctx context.Context, queries *db.Queries, id uuid.UUID) (db.GetComponentByIDRow, error) {
	target, err := queries.GetMaintenanceComponent(ctx, id)
	if err != nil {
		return db.GetComponentByIDRow{}, err
	}
	if _, err := queries.LockMaintenanceAsset(ctx, target.AssetID); err != nil {
		return db.GetComponentByIDRow{}, err
	}
	return queries.GetComponentByID(ctx, id)
}

func SearchAssetComponentCategories(pool *pgxpool.Pool, client bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		assetID, ok := utils.ParseUUIDParam(c, "asset_id")
		if !ok {
			return
		}
		userID := uuid.Nil
		if client {
			userID, ok = requestUserID(c)
			if !ok {
				return
			}
		}
		filters := utils.ReadListFilters(c)
		search := filters.Text("search")
		sortBy := filters.Enum("sort", "CATALOG")
		if !filters.Valid() {
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		queries := db.New(pool)
		limit, offset, page := utils.ParsePagination(c)
		rows, err := queries.SearchAssetComponentCategories(ctx, db.SearchAssetComponentCategoriesParams{
			AssetID: assetID, StaffScope: !client, ClientUserID: userID, SearchText: search, PageLimit: limit, PageOffset: offset,
			SortByCatalog: sortBy == "CATALOG",
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Could not load component categories."})
			return
		}
		total, err := queries.CountAssetComponentCategories(ctx, db.CountAssetComponentCategoriesParams{
			AssetID: assetID, StaffScope: !client, ClientUserID: userID, SearchText: search,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Could not count component categories."})
			return
		}
		c.JSON(http.StatusOK, dto.PaginatedResponse{Data: rows, Meta: utils.BuildMeta(page, total)})
	}
}
