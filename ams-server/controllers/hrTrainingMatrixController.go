package controllers

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/dto"
	"github.com/maisarasherif/asset-management-system/ams-server/utils"
)

func parseComplianceDocumentNumber(input *string) (pgtype.Text, error) {
	if input == nil {
		return pgtype.Text{}, nil
	}
	number := strings.TrimSpace(*input)
	if utf8.RuneCountInString(number) > 100 || strings.IndexFunc(number, unicode.IsControl) != -1 {
		return pgtype.Text{}, errors.New("enter a document number of up to 100 characters without line breaks or control characters")
	}
	return pgtype.Text{String: number, Valid: number != ""}, nil
}

func GetComplianceDocumentNumber(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		recordID, ok := utils.ParseUUIDParam(c, "record_id")
		if !ok {
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		version, err := db.New(pool).GetCurrentComplianceDocumentNumber(ctx, recordID)
		if errors.Is(err, pgx.ErrNoRows) {
			c.JSON(http.StatusNotFound, gin.H{"error": "current compliance record version not found"})
			return
		}
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch the document number"})
			return
		}
		c.JSON(http.StatusOK, version)
	}
}

func CorrectComplianceDocumentNumber(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		recordID, ok := utils.ParseUUIDParam(c, "record_id")
		if !ok {
			return
		}
		versionID, ok := utils.ParseUUIDParam(c, "version_id")
		if !ok {
			return
		}
		var input struct {
			UpdatedAt time.Time `json:"updated_at"`
			Number    *string   `json:"document_number"`
		}
		if err := c.ShouldBindJSON(&input); err != nil || input.Number == nil || input.UpdatedAt.IsZero() {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Provide a document number or an empty string and the original update timestamp. Reopen the editor and try again."})
			return
		}
		number, err := parseComplianceDocumentNumber(input.Number)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		tx, err := pool.Begin(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to begin the document number update"})
			return
		}
		defer tx.Rollback(ctx)
		queries := db.New(tx)
		_, err = lockActiveComplianceRecordForWrite(ctx, queries, recordID)
		if errors.Is(err, pgx.ErrNoRows) {
			c.JSON(http.StatusNotFound, gin.H{"error": "compliance record not found"})
			return
		}
		if errors.Is(err, errComplianceRecordArchived) {
			c.JSON(http.StatusConflict, gin.H{"code": "STALE_EDIT", "error": "the compliance record has been archived"})
			return
		}
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to lock the compliance record"})
			return
		}
		_, err = expectedComplianceVersion(ctx, queries, recordID, versionID, input.UpdatedAt)
		var count int64
		if err == nil {
			count, err = queries.CorrectComplianceDocumentNumber(ctx, db.CorrectComplianceDocumentNumberParams{
				ExpectedUpdatedAt: input.UpdatedAt, RecordID: recordID, VersionID: versionID, DocumentNumber: number,
			})
		}
		if err != nil && !errors.Is(err, errStaleComplianceVersion) {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update the document number"})
			return
		}
		if count == 0 {
			c.JSON(http.StatusConflict, gin.H{"code": "STALE_EDIT", "error": "the record version changed. Reopen the editor and try again."})
			return
		}
		if err := tx.Commit(ctx); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to save the document number"})
			return
		}
		c.Status(http.StatusNoContent)
	}
}

func GetHRTrainingMatrixOptions(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		queries := db.New(pool)
		people, err := queries.GetHRTrainingMatrixPeople(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load active personnel"})
			return
		}
		types, err := queries.GetHRTrainingMatrixRecordTypes(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load personnel record types"})
			return
		}
		c.JSON(http.StatusOK, gin.H{"people": dto.NormalizeListData(people), "record_types": dto.NormalizeListData(types)})
	}
}

func PreviewHRTrainingMatrix(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20)
		var selection struct {
			db.GetHRTrainingMatrixRowsParams
			RecordTypeIDs []uuid.UUID `json:"record_type_ids"`
		}
		if err := c.ShouldBindJSON(&selection); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "select personnel and valid record types"})
			return
		}
		input := selection.GetHRTrainingMatrixRowsParams
		// Older clients request expiry and number fields independently.
		if selection.RecordTypeIDs != nil {
			input.ExpiryTypeIds = selection.RecordTypeIDs
			input.NumberTypeIds = selection.RecordTypeIDs
		}
		if len(input.PersonIds) == 0 || (selection.RecordTypeIDs == nil && len(input.NumberTypeIds) > 2) ||
			slices.Contains(input.PersonIds, uuid.Nil) ||
			slices.Contains(input.ExpiryTypeIds, uuid.Nil) || slices.Contains(input.NumberTypeIds, uuid.Nil) {
			c.JSON(http.StatusBadRequest, gin.H{"error": "select personnel and valid record types"})
			return
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		rows, err := db.New(pool).GetHRTrainingMatrixRows(ctx, input)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to load the selected compliance records"})
			return
		}
		c.JSON(http.StatusOK, dto.NormalizeListData(rows))
	}
}
