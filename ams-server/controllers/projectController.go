package controllers

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/dto"
	"github.com/maisarasherif/asset-management-system/ams-server/utils"
)

func GetProjects(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		projects, err := db.New(pool).GetAllProjects(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch projects"})
			return
		}

		c.JSON(http.StatusOK, dto.NormalizeListData(projects))
	}
}

func bindProjectInput(c *gin.Context) (dto.ProjectInput, bool) {
	var input dto.ProjectInput
	if err := c.ShouldBindJSON(&input); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input"})
		return input, false
	}
	input.ProjectName = strings.TrimSpace(input.ProjectName)
	if input.ProjectName == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Enter a project name."})
		return input, false
	}
	if err := validate.Struct(input); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "validation failed", "details": err.Error()})
		return input, false
	}
	return input, true
}

func AddProject(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		input, ok := bindProjectInput(c)
		if !ok {
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		project, err := db.New(pool).CreateProject(ctx, db.CreateProjectParams{
			ProjectName: input.ProjectName,
			Description: input.Description,
			Status:      input.Status,
		})
		if err != nil {
			c.JSON(http.StatusConflict, gin.H{"error": "failed to create project"})
			return
		}

		c.JSON(http.StatusCreated, project)
	}
}

func UpdateProject(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		projectID, ok := utils.ParseUUIDParam(c, "project_id")
		if !ok {
			return
		}

		input, ok := bindProjectInput(c)
		if !ok {
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		if input.UpdatedAt.IsZero() {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Missing update timestamp. Reopen the form and try again."})
			return
		}
		rows, err := db.New(pool).UpdateProject(ctx, db.UpdateProjectParams{ExpectedUpdatedAt: input.UpdatedAt,
			ProjectName: input.ProjectName,
			Description: input.Description,
			Status:      input.Status,
			ProjectID:   projectID,
		})
		if err != nil {
			c.JSON(http.StatusConflict, gin.H{"error": "failed to update project"})
			return
		}
		if rows == 0 {
			if _, readErr := db.New(pool).GetProjectByID(ctx, projectID); errors.Is(readErr, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "project not found"})
				return
			} else if readErr != nil {
				c.JSON(500, gin.H{"error": "Could not check project."})
				return
			}
			c.JSON(http.StatusConflict, gin.H{"code": "STALE_EDIT", "error": "This record has changed. Reopen it and try again."})
			return
		}

		c.JSON(http.StatusOK, gin.H{"message": "project updated successfully"})
	}
}

func GetUserProjectAccess(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		access, err := db.New(pool).ListAllUserProjectAccess(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch project access"})
			return
		}

		c.JSON(http.StatusOK, dto.NormalizeListData(access))
	}
}

func UpsertUserProjectAccess(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		userID, ok := utils.ParseUUIDParam(c, "user_id")
		if !ok {
			return
		}

		var input dto.UserProjectAccessInput
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid input"})
			return
		}
		if err := validate.Struct(input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "validation failed", "details": err.Error()})
			return
		}

		projectID, err := utils.ParseUUID(input.ProjectID, "project_id")
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		queries := db.New(pool)
		if _, err := queries.GetProjectByID(ctx, projectID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "project not found"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to validate project"})
			return
		}

		access, err := queries.UpsertUserProjectAccess(ctx, db.UpsertUserProjectAccessParams{
			UserID:    userID,
			ProjectID: projectID,
			Status:    input.Status,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			c.JSON(http.StatusNotFound, gin.H{"error": "user not found"})
			return
		}
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to save project access"})
			return
		}

		c.JSON(http.StatusOK, access)
	}
}

func UpdateUserProjectAccess(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		accessID, ok := utils.ParseUUIDParam(c, "access_id")
		if !ok {
			return
		}

		var input dto.UserProjectAccessInput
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

		rows, err := db.New(pool).UpdateUserProjectAccessStatus(ctx, db.UpdateUserProjectAccessStatusParams{
			Status:   input.Status,
			AccessID: accessID,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update project access"})
			return
		}
		if rows == 0 {
			c.JSON(http.StatusNotFound, gin.H{"error": "project access not found"})
			return
		}

		c.JSON(http.StatusOK, gin.H{"message": "project access updated successfully"})
	}
}

func DeleteUserProjectAccess(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		accessID, ok := utils.ParseUUIDParam(c, "access_id")
		if !ok {
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		rows, err := db.New(pool).DeleteUserProjectAccess(ctx, accessID)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to delete project access"})
			return
		}
		if rows == 0 {
			c.JSON(http.StatusNotFound, gin.H{"error": "project access not found"})
			return
		}

		c.JSON(http.StatusOK, gin.H{"message": "project access deleted successfully"})
	}
}

func SearchProjects(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		limit, offset, page := utils.ParsePagination(c)
		filters := utils.ReadListFilters(c)
		search := filters.Text("search")
		filterStatus := filters.Enum("status", "ACTIVE", "ARCHIVED")
		if !filters.Valid() {
			return
		}
		queries := db.New(pool)
		rows, err := queries.SearchProjects(ctx, db.SearchProjectsParams{SearchText: search, FilterStatus: filterStatus, PageLimit: limit, PageOffset: offset})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Could not search this list."})
			return
		}
		total, err := queries.CountSearchProjects(ctx, db.CountSearchProjectsParams{SearchText: search, FilterStatus: filterStatus})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Could not count matching results."})
			return
		}
		c.JSON(http.StatusOK, dto.PaginatedResponse{Data: rows, Meta: utils.BuildMeta(page, total)})
	}
}

func SearchUserProjectAccess(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		limit, offset, page := utils.ParsePagination(c)
		filters := utils.ReadListFilters(c)
		search := filters.Text("search")
		filterProject := filters.UUID("project_id")
		filterUser := filters.UUID("user_id")
		filterStatus := filters.Enum("status", "ACTIVE", "SUSPENDED")
		if !filters.Valid() {
			return
		}
		queries := db.New(pool)
		rows, err := queries.SearchUserProjectAccess(ctx, db.SearchUserProjectAccessParams{SearchText: search, FilterProject: filterProject, FilterUser: filterUser, FilterStatus: filterStatus, PageLimit: limit, PageOffset: offset})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Could not search this list."})
			return
		}
		total, err := queries.CountSearchUserProjectAccess(ctx, db.CountSearchUserProjectAccessParams{SearchText: search, FilterProject: filterProject, FilterUser: filterUser, FilterStatus: filterStatus})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Could not count matching results."})
			return
		}
		c.JSON(http.StatusOK, dto.PaginatedResponse{Data: rows, Meta: utils.BuildMeta(page, total)})
	}
}
