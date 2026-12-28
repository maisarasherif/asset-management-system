package controllers

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/dto"
	"github.com/maisarasherif/asset-management-system/ams-server/utils"
	"github.com/riverqueue/river"
)

type complianceVersionWriteInput struct {
	dto.ComplianceRecordVersionInput
	VersionID uuid.UUID `json:"version_id"`
	UpdatedAt time.Time `json:"updated_at"`
}

var (
	errComplianceRecordArchived = errors.New("compliance record is archived")
	errStaleComplianceVersion   = errors.New("the record changed. Reopen the editor and try again.")
)

func lockActiveComplianceRecordForWrite(ctx context.Context, queries *db.Queries, recordID uuid.UUID) (db.ComplianceRecord, error) {
	record, err := queries.LockComplianceRecord(ctx, recordID)
	if err == nil && record.Status != "ACTIVE" {
		return record, errComplianceRecordArchived
	}
	return record, err
}

// The caller holds the Compliance Record lock until the transaction ends.
func expectedComplianceVersion(ctx context.Context, queries *db.Queries, recordID, versionID uuid.UUID, updatedAt time.Time) (db.GetCurrentComplianceVersionForEditRow, error) {
	current, err := queries.GetCurrentComplianceVersionForEdit(ctx, recordID)
	if errors.Is(err, pgx.ErrNoRows) {
		return current, errStaleComplianceVersion
	}
	if err != nil {
		return current, err
	}
	if current.VersionID != versionID || !current.UpdatedAt.Equal(updatedAt) {
		return current, errStaleComplianceVersion
	}
	return current, nil
}

func GetComplianceVersionForEdit(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		recordID, ok := utils.ParseUUIDParam(c, "record_id")
		if !ok {
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		current, err := db.New(pool).GetCurrentComplianceVersionForEdit(ctx, recordID)
		if errors.Is(err, pgx.ErrNoRows) {
			c.JSON(http.StatusNotFound, gin.H{"error": "current compliance record version not found"})
			return
		}
		if err != nil {
			lifecycleFailure(c, err)
			return
		}
		c.JSON(http.StatusOK, current)
	}
}

func SaveComplianceVersion(pool *pgxpool.Pool, riverClient *river.Client[pgx.Tx]) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		recordID, ok := utils.ParseUUIDParam(c, "record_id")
		if !ok {
			return
		}
		var input complianceVersionWriteInput
		if err := c.ShouldBindJSON(&input); err != nil || input.VersionID == uuid.Nil ||
			input.UpdatedAt.IsZero() || input.DocumentNumber == nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "provide the current version and document number, or leave the number blank"})
			return
		}
		number, err := parseComplianceDocumentNumber(input.DocumentNumber)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		tx, err := pool.Begin(ctx)
		if err != nil {
			lifecycleFailure(c, err)
			return
		}
		defer tx.Rollback(ctx)
		queries := db.New(tx)
		record, err := lockActiveComplianceRecordForWrite(ctx, queries, recordID)
		if errors.Is(err, pgx.ErrNoRows) {
			c.JSON(http.StatusNotFound, gin.H{"error": "compliance record not found"})
			return
		}
		if errors.Is(err, errComplianceRecordArchived) {
			c.JSON(http.StatusConflict, gin.H{"error": "the compliance record has been archived"})
			return
		}
		if err != nil {
			lifecycleFailure(c, err)
			return
		}
		current, err := expectedComplianceVersion(ctx, queries, recordID, input.VersionID, input.UpdatedAt)
		if errors.Is(err, errStaleComplianceVersion) {
			c.JSON(http.StatusConflict, gin.H{"error": errStaleComplianceVersion.Error()})
			return
		}
		if err != nil {
			lifecycleFailure(c, err)
			return
		}

		sameIssue := sameComplianceDate(input.IssueDate, current.IssueDate)
		sameExpiry := sameComplianceDate(input.ExpiryDate, current.ExpiryDate)
		newVersion := !sameIssue || !sameExpiry || input.DocumentFile != current.DocumentFile
		if newVersion {
			recordType, err := queries.GetComplianceRecordTypeByID(ctx, record.RecordTypeID)
			if err != nil {
				lifecycleFailure(c, err)
				return
			}
			if err := validateActiveHRAdminSubject(ctx, queries, record.SubjectType, record.SubjectID); err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
				return
			}
			if err := validateComplianceVersionInput(recordType, input.IssueDate, input.ExpiryDate, input.DocumentFile); err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
				return
			}
			if !checkHRAdminDocumentForAttachment(c, ctx, queries, input.DocumentFile) {
				return
			}
			if sameIssue {
				input.IssueDate = current.IssueDate
			}
			if sameExpiry {
				input.ExpiryDate = current.ExpiryDate
			}
			if _, err := createNextComplianceVersion(ctx, queries, recordID, input.ComplianceRecordVersionInput, number); err != nil {
				lifecycleFailure(c, err)
				return
			}
		} else if number != current.DocumentNumber || input.IssuingAuthority != current.IssuingAuthority || input.Notes != current.Notes {
			if err := queries.UpdateCurrentComplianceVersionDetails(ctx, db.UpdateCurrentComplianceVersionDetailsParams{
				VersionID: current.VersionID, DocumentNumber: number, IssuingAuthority: input.IssuingAuthority, Notes: input.Notes,
			}); err != nil {
				lifecycleFailure(c, err)
				return
			}
		}
		if err := tx.Commit(ctx); err != nil {
			lifecycleFailure(c, err)
			return
		}
		if !sameExpiry {
			triggerHRAdminRecordReminderCheck(c.Request.Context(), pool, riverClient, recordID)
		}
		c.Status(http.StatusNoContent)
	}
}

func sameComplianceDate(left, right *time.Time) bool {
	if left == nil || right == nil {
		return left == nil && right == nil
	}
	return utils.DubaiDocumentDate(*left) == utils.DubaiDocumentDate(*right)
}

func createNextComplianceVersion(ctx context.Context, queries *db.Queries, recordID uuid.UUID, input dto.ComplianceRecordVersionInput, number pgtype.Text) (db.ComplianceRecordVersion, error) {
	if err := queries.SupersedeCurrentComplianceRecordVersion(ctx, recordID); err != nil {
		return db.ComplianceRecordVersion{}, err
	}
	return queries.CreateComplianceRecordVersion(ctx, db.CreateComplianceRecordVersionParams{
		RecordID: recordID, IssueDate: input.IssueDate, ExpiryDate: input.ExpiryDate, DocumentFile: input.DocumentFile,
		DocumentNumber: number, IssuingAuthority: input.IssuingAuthority, Notes: input.Notes,
	})
}
