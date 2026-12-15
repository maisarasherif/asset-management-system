package controllers

import (
	"context"
	"errors"
	"net/http"
	"strings"

	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/dto"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type projectAssignment struct {
	id    *uuid.UUID
	label string
}

func readProjectAssignment(c *gin.Context, ctx context.Context, queries *db.Queries, input dto.ProjectAssignmentInput, current *projectAssignment) (projectAssignment, bool) {
	conflict := func() (projectAssignment, bool) {
		c.JSON(http.StatusConflict, gin.H{"error": "Reopen the form and reselect the project before saving."})
		return projectAssignment{}, false
	}

	if input.AssignedProjectID == nil {
		if current == nil {
			if input.AssignedProject != nil && strings.TrimSpace(*input.AssignedProject) != "" {
				return conflict()
			}
			return projectAssignment{}, true
		}
		if input.AssignedProject == nil {
			return *current, true
		}
		if current.id == nil {
			if *input.AssignedProject == current.label ||
				(strings.TrimSpace(*input.AssignedProject) == "" && strings.TrimSpace(current.label) == "") {
				return *current, true
			}
			return conflict()
		}
		project, err := queries.GetProjectByID(ctx, *current.id)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load the current project"})
			return projectAssignment{}, false
		}
		if strings.EqualFold(strings.TrimSpace(*input.AssignedProject), strings.TrimSpace(project.ProjectName)) {
			return *current, true
		}
		return conflict()
	}

	id, err := parseOptionalProjectID(*input.AssignedProjectID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid assigned_project_id"})
		return projectAssignment{}, false
	}
	if current != nil {
		if input.ExpectedAssignedProjectID == nil {
			return conflict()
		}
		expected, err := parseOptionalProjectID(*input.ExpectedAssignedProjectID)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid expected_assigned_project_id"})
			return projectAssignment{}, false
		}
		if (expected == nil) != (current.id == nil) || (expected != nil && *expected != *current.id) {
			return conflict()
		}
	}
	if id == nil {
		return projectAssignment{}, true
	}

	project, err := queries.GetProjectByID(ctx, *id)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		c.JSON(http.StatusBadRequest, gin.H{"error": "assigned project not found"})
	case err != nil:
		c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load the assigned project"})
	case strings.TrimSpace(project.ProjectName) == "":
		c.JSON(http.StatusBadRequest, gin.H{"error": "assigned project has no name"})
	default:
		return projectAssignment{id: id, label: project.ProjectName}, true
	}
	return projectAssignment{}, false
}

func parseOptionalProjectID(value string) (*uuid.UUID, error) {
	if value == "" {
		return nil, nil
	}
	id, err := uuid.Parse(value)
	if err != nil {
		return nil, err
	}
	if id == uuid.Nil {
		return nil, errors.New("zero project ID")
	}
	return &id, nil
}
