package controllers

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/utils"
)

const (
	archivedCertificateMessage       = "Archived certificates are read-only."
	fixedCertificateComponentMessage = "A certificate must stay on its original component."
)

func certificateLifecycleConflict(c *gin.Context, err error) bool {
	var dbError *pgconn.PgError
	if !errors.As(err, &dbError) {
		return false
	}
	switch dbError.ConstraintName {
	case "certificate_fixed_component", "certificate_archived":
		certificateConflict(c, dbError.Message)
	case "certificate_unfinished_approval":
		payload := gin.H{}
		_ = json.Unmarshal([]byte(dbError.Detail), &payload)
		payload["error"] = dbError.Message
		c.JSON(http.StatusConflict, payload)
	case "certificate_retained_history":
		if c.Param("certificate_id") != "" {
			certificateConflict(c, "Certificate history must stay on the original equipment. Use Archive to retire an active certificate.")
		} else {
			certificateConflict(c, "This equipment has retained certificate history and cannot be deleted.")
		}
	default:
		return false
	}
	return true
}

func ArchiveCertificate(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, ok := utils.ParseUUIDParam(c, "certificate_id")
		if !ok {
			return
		}
		userID, _ := utils.GetUserIdFromContext(c)
		actor, err := utils.ParseUUID(userID, "user_id")
		if err != nil {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
			return
		}
		var input struct {
			Reason string `json:"reason"`
		}
		if err := c.ShouldBindJSON(&input); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid archive request"})
			return
		}
		reason := strings.TrimSpace(input.Reason)
		if reason == "" || len([]rune(reason)) > 500 {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Enter an archive reason of 1 to 500 characters."})
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		tx, err := pool.Begin(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to archive certificate"})
			return
		}
		defer tx.Rollback(context.Background())
		q := db.New(tx)
		archived, err := q.LockCertificateForArchive(ctx, id)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			c.JSON(http.StatusNotFound, gin.H{"error": "certificate not found"})
			return
		case err != nil:
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to archive certificate"})
			return
		case archived != nil:
			certificateConflict(c, archivedCertificateMessage)
			return
		}
		blocker, err := q.GetCertificateArchiveBlocker(ctx, id)
		if err == nil {
			c.JSON(http.StatusConflict, gin.H{
				"error":          "Finish or abandon the renewal and complete any required file cleanup before archiving.",
				"certificate_id": id, "issuance_id": blocker.IssuanceID,
				"state": blocker.State, "cleanup_state": blocker.CleanupState,
			})
			return
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to check certificate approvals"})
			return
		}
		if err = q.ArchiveCertificate(ctx, db.ArchiveCertificateParams{
			CertificateID: id, ActorID: &actor, Reason: pgtype.Text{String: reason, Valid: true},
		}); err != nil {
			if !certificateLifecycleConflict(c, err) {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to archive certificate"})
			}
			return
		}
		if err := tx.Commit(ctx); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to archive certificate"})
			return
		}
		c.JSON(http.StatusOK, gin.H{"message": "Certificate archived."})
	}
}
