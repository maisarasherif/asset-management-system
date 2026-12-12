package controllers

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net/http"
	"os"
	"strconv"
	"strings"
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

func computeCertificateStatus(expiryDate time.Time) string {
	return computeCertificateStatusAt(expiryDate, time.Now())
}

func computeCertificateStatusAt(expiryDate time.Time, now time.Time) string {
	expiryYear, expiryMonth, expiryDay := expiryDate.Date()
	nowYear, nowMonth, nowDay := now.Date()
	expiryCalendarDate := time.Date(expiryYear, expiryMonth, expiryDay, 0, 0, 0, 0, time.UTC)
	todayCalendarDate := time.Date(nowYear, nowMonth, nowDay, 0, 0, 0, 0, time.UTC)
	daysUntilExpiry := int(expiryCalendarDate.Sub(todayCalendarDate).Hours() / 24)
	if daysUntilExpiry < 0 {
		return "EXPIRED"
	} else if daysUntilExpiry <= 30 {
		return "EXPIRING_SOON"
	}
	return "VALID"
}

func currentCertificateStatus(storedStatus string, expiryDate *time.Time) string {
	return currentCertificateStatusAt(storedStatus, expiryDate, time.Now())
}

func currentCertificateStatusAt(storedStatus string, expiryDate *time.Time, now time.Time) string {
	if expiryDate == nil {
		if storedStatus == "" {
			return "PENDING"
		}
		return storedStatus
	}
	return computeCertificateStatusAt(*expiryDate, now)
}

func externalNumber(input *string, current string) string {
	if input == nil {
		return current
	}
	return strings.TrimSpace(*input)
}

func buildCertificateResponse(
	ctx context.Context,
	queries *db.Queries,
	certificateID uuid.UUID,
	displayID string,
	componentID uuid.UUID,
	certificateName string,
	externalNumber string,
	issueDate *time.Time,
	expiryDate *time.Time,
	certificateFile string,
	issuingAuthority string,
	status string,
	testID uuid.UUID,
	imcaRef string,
	imcaD018 string,
	maintenanceNotes string,
	createdAt time.Time,
	updatedAt time.Time,
) (dto.CertificateResponse, error) {
	categories, err := queries.GetCompetencyCategoriesByCertificateID(ctx, certificateID)
	if err != nil {
		return dto.CertificateResponse{}, err
	}
	categoryIDs, allowedCategories := buildCompetencyCategoryRules(categories)

	return dto.CertificateResponse{
		CertificateID:               certificateID.String(),
		DisplayID:                   displayID,
		ComponentID:                 componentID.String(),
		CertificateName:             certificateName,
		ExternalNumber:              externalNumber,
		IssueDate:                   issueDate,
		ExpiryDate:                  expiryDate,
		CertificateFile:             certificateFile,
		IssuingAuthority:            issuingAuthority,
		Status:                      status,
		TestID:                      testID.String(),
		IMCARef:                     imcaRef,
		IMCAD018:                    imcaD018,
		MaintenanceNotes:            maintenanceNotes,
		CompetencyCategoryIDs:       categoryIDs,
		AllowedCompetencyCategories: allowedCategories,
		CreatedAt:                   createdAt,
		UpdatedAt:                   updatedAt,
	}, nil
}

func validateCertificateRenewalDates(requiresRenewal bool, issueDate *time.Time, expiryDate *time.Time) error {
	if requiresRenewal {
		if expiryDate == nil {
			return fmt.Errorf("expiry date is required for renewable test/certificate types")
		}
		if issueDate != nil && expiryDate.Before(*issueDate) {
			return fmt.Errorf("expiry date must be after issue date")
		}
		return nil
	}
	if expiryDate != nil {
		return fmt.Errorf("expiry date must be omitted for one-time test/certificate types")
	}
	return nil
}

func certificateStatusForRenewalMode(requiresRenewal bool, issueDate *time.Time, expiryDate *time.Time, fallback string) string {
	if requiresRenewal {
		if expiryDate != nil {
			return computeCertificateStatus(*expiryDate)
		}
		return currentCertificateStatus(fallback, expiryDate)
	}
	if issueDate != nil {
		return "VALID"
	}
	return currentCertificateStatus(fallback, expiryDate)
}

const maxCertificateFileSize = 10 * 1024 * 1024
const maxCertificateUploadRequestSize = maxCertificateFileSize + 512*1024

func GetCertificates(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		limit, offset, query := utils.ParsePagination(c)
		queries := db.New(pool)

		certificates, err := queries.GetAllCertificatesPaginated(ctx, db.GetAllCertificatesPaginatedParams{
			Limit:  limit,
			Offset: offset,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch certificates"})
			return
		}
		for i := range certificates {
			certificates[i].Status = currentCertificateStatus(certificates[i].Status, certificates[i].ExpiryDate)
		}

		total, err := queries.CountCertificates(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count certificates"})
			return
		}

		c.JSON(http.StatusOK, dto.PaginatedResponse{
			Data: certificates,
			Meta: utils.BuildMeta(query, total),
		})
	}
}

func GetCertificate(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		certificateID, ok := utils.ParseUUIDParam(c, "certificate_id")
		if !ok {
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		queries := db.New(pool)

		certificate, err := queries.GetCertificateByID(ctx, certificateID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "certificate not found"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch certificate"})
			return
		}
		certificate.Status = currentCertificateStatus(certificate.Status, certificate.ExpiryDate)
		response, err := buildCertificateResponse(
			ctx,
			queries,
			certificate.CertificateID,
			certificate.DisplayID,
			certificate.ComponentID,
			certificate.CertificateName,
			certificate.ExternalNumber,
			certificate.IssueDate,
			certificate.ExpiryDate,
			certificate.CertificateFile,
			certificate.IssuingAuthority,
			certificate.Status,
			certificate.TestID,
			certificate.ImcaRef,
			certificate.ImcaD018,
			certificate.MaintenanceNotes,
			certificate.CreatedAt,
			certificate.UpdatedAt,
		)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch certificate competency categories"})
			return
		}

		c.JSON(http.StatusOK, response)
	}
}

func GetTestTypes(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		queries := db.New(pool)

		testTypes, err := queries.GetAllTestTypes(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch test types"})
			return
		}

		c.JSON(http.StatusOK, dto.NormalizeListData(testTypes))
	}
}

func GetCertificatesByComponent(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		componentID, ok := utils.ParseUUIDParam(c, "component_id")
		if !ok {
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		limit, offset, query := utils.ParsePagination(c)
		queries := db.New(pool)

		_, err := queries.GetComponentByID(ctx, componentID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "component not found"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch component"})
			return
		}

		filters := utils.ReadListFilters(c)
		status := filters.Enum("status", "VALID", "EXPIRING_SOON", "EXPIRED", "PENDING")
		sortBy := filters.Enum("sort", "RISK")
		testID := filters.UUID("test_id")
		search := filters.Text("search")
		if !filters.Valid() {
			return
		}
		now := time.Now()
		certificates, err := queries.SearchComponentCertificates(ctx, db.SearchComponentCertificatesParams{
			SortByRisk:   sortBy == "RISK",
			FilterStatus: status, FilterTest: testID, SearchText: search, AsOf: now.Format(time.DateOnly), ComponentID: componentID, PageLimit: limit, PageOffset: offset,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch certificates"})
			return
		}
		for i := range certificates {
			certificates[i].Status = currentCertificateStatusAt(certificates[i].Status, certificates[i].ExpiryDate, now)
		}

		total, err := queries.CountSearchComponentCertificates(ctx, db.CountSearchComponentCertificatesParams{FilterStatus: status, FilterTest: testID, SearchText: search, AsOf: now.Format(time.DateOnly), ComponentID: componentID})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count certificates"})
			return
		}

		c.JSON(http.StatusOK, dto.PaginatedResponse{
			Data: certificates,
			Meta: utils.BuildMeta(query, total),
		})
	}
}

func AddCertificate(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		var input dto.CertificateInput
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

		queries := db.New(pool)

		componentID, err := utils.ParseUUID(input.ComponentID, "component_id")
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}

		testID, err := utils.ParseUUID(input.TestID, "test_id")
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		categoryIDs, err := parseCompetencyCategoryIDs(input.CompetencyCategoryIDs)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}

		tx, err := pool.Begin(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to begin certificate creation transaction"})
			return
		}
		defer tx.Rollback(ctx)
		queries = db.New(tx)

		_, err = queries.GetComponentByID(ctx, componentID)
		if err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "component not found"})
			return
		}
		if err := validateActiveCompetencyCategoryIDs(ctx, queries, categoryIDs); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}

		testType, err := queries.GetTestTypeByID(ctx, testID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "test type not found"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to validate test type"})
			return
		}

		issueDate := input.IssueDate
		expiryDate := input.ExpiryDate
		if err := validateCertificateRenewalDates(testType.RequiresRenewal, &issueDate, expiryDate); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}

		certificate, err := queries.CreateCertificate(ctx, db.CreateCertificateParams{
			ExternalNumber:   externalNumber(input.ExternalNumber, ""),
			ComponentID:      componentID,
			CertificateName:  input.CertificateName,
			IssueDate:        &issueDate,
			ExpiryDate:       expiryDate,
			CertificateFile:  "",
			IssuingAuthority: input.IssuingAuthority,
			Status:           certificateStatusForRenewalMode(testType.RequiresRenewal, &issueDate, expiryDate, ""),
			TestID:           testID,
			ImcaRef:          input.IMCARef,
			ImcaD018:         input.IMCAD018,
			MaintenanceNotes: input.MaintenanceNotes,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to add certificate"})
			return
		}
		if err := setCertificateCompetencyCategories(ctx, queries, certificate.CertificateID, categoryIDs); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to set certificate competency categories"})
			return
		}
		response, err := buildCertificateResponse(
			ctx,
			queries,
			certificate.CertificateID,
			certificate.DisplayID,
			certificate.ComponentID,
			certificate.CertificateName,
			certificate.ExternalNumber,
			certificate.IssueDate,
			certificate.ExpiryDate,
			certificate.CertificateFile,
			certificate.IssuingAuthority,
			certificate.Status,
			certificate.TestID,
			certificate.ImcaRef,
			certificate.ImcaD018,
			certificate.MaintenanceNotes,
			certificate.CreatedAt,
			certificate.UpdatedAt,
		)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch certificate competency categories"})
			return
		}
		if err := tx.Commit(ctx); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to commit certificate creation"})
			return
		}

		expiryStr := ""
		if certificate.ExpiryDate != nil {
			expiryStr = certificate.ExpiryDate.Format("2006-01-02")
		}

		userID, _ := utils.GetUserIdFromContext(c)
		logger.Log.Info().
			Str("certificate_id", certificate.CertificateID.String()).
			Str("certificate_name", certificate.CertificateName).
			Str("component_id", certificate.ComponentID.String()).
			Str("test_id", certificate.TestID.String()).
			Str("status", certificate.Status).
			Str("expiry_date", expiryStr).
			Str("created_by", userID).
			Msg("certificate added successfully")

		c.JSON(http.StatusCreated, response)
	}
}

func UpdateCertificate(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		certificateID, ok := utils.ParseUUIDParam(c, "certificate_id")
		if !ok {
			return
		}

		var input dto.CertificateInput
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

		queries := db.New(pool)

		existing, err := queries.GetCertificateByID(ctx, certificateID)
		if err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "certificate not found"})
			return
		}

		componentID, err := utils.ParseUUID(input.ComponentID, "component_id")
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}

		testID, err := utils.ParseUUID(input.TestID, "test_id")
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}

		_, err = queries.GetComponentByID(ctx, componentID)
		if err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "component not found"})
			return
		}

		testType, err := queries.GetTestTypeByID(ctx, testID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "test type not found"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to validate test type"})
			return
		}

		issueDate := input.IssueDate
		expiryDate := input.ExpiryDate
		if err := validateCertificateRenewalDates(testType.RequiresRenewal, &issueDate, expiryDate); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
		newStatus := certificateStatusForRenewalMode(testType.RequiresRenewal, &issueDate, expiryDate, existing.Status)

		rows, err := queries.UpdateCertificate(ctx, db.UpdateCertificateParams{
			ExternalNumber:   externalNumber(input.ExternalNumber, existing.ExternalNumber),
			ComponentID:      componentID,
			CertificateName:  input.CertificateName,
			IssueDate:        &issueDate,
			ExpiryDate:       expiryDate,
			CertificateFile:  existing.CertificateFile,
			IssuingAuthority: input.IssuingAuthority,
			Status:           newStatus,
			TestID:           testID,
			ImcaRef:          input.IMCARef,
			ImcaD018:         input.IMCAD018,
			MaintenanceNotes: input.MaintenanceNotes,
			CertificateID:    certificateID,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update certificate"})
			return
		}
		if rows == 0 {
			c.JSON(http.StatusNotFound, gin.H{"error": "certificate not found"})
			return
		}

		userID, _ := utils.GetUserIdFromContext(c)
		logger.Log.Info().
			Str("certificate_id", certificateID.String()).
			Str("certificate_name", existing.CertificateName).
			Str("old_status", existing.Status).
			Str("new_status", newStatus).
			Str("updated_by", userID).
			Msg("certificate updated")

		c.JSON(http.StatusOK, gin.H{"message": "certificate updated successfully"})
	}
}

func DeleteCertificate(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		certificateID, ok := utils.ParseUUIDParam(c, "certificate_id")
		if !ok {
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		queries := db.New(pool)

		existing, err := queries.GetCertificateByID(ctx, certificateID)
		if err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "certificate not found"})
			return
		}

		rows, err := queries.DeleteCertificate(ctx, certificateID)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to delete certificate"})
			return
		}
		if rows == 0 {
			c.JSON(http.StatusNotFound, gin.H{"error": "certificate not found"})
			return
		}

		userID, _ := utils.GetUserIdFromContext(c)
		logger.Log.Warn().
			Str("certificate_id", certificateID.String()).
			Str("certificate_name", existing.CertificateName).
			Str("component_id", existing.ComponentID.String()).
			Str("deleted_by", userID).
			Msg("certificate deleted")

		c.JSON(http.StatusOK, gin.H{"message": "certificate deleted successfully"})
	}
}

func GetExpiringCertificates(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		daysThreshold := 30
		if daysThresholdStr := os.Getenv("EXPIRY_ALERT_DAYS"); daysThresholdStr != "" {
			if threshold, err := strconv.Atoi(daysThresholdStr); err == nil {
				daysThreshold = threshold
			}
		}

		thresholdDate := time.Now().AddDate(0, 0, daysThreshold)
		queries := db.New(pool)

		certificates, err := queries.GetExpiringCertificates(ctx, &thresholdDate)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch expiring certificates"})
			return
		}

		c.JSON(http.StatusOK, dto.NormalizeListData(certificates))
	}
}

func PatchCertificate(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		certificateID, ok := utils.ParseUUIDParam(c, "certificate_id")
		if !ok {
			return
		}

		var input dto.PatchCertificateInput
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

		queries := db.New(pool)

		existing, err := queries.GetCertificateByID(ctx, certificateID)
		if err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "certificate not found"})
			return
		}

		componentID := existing.ComponentID
		certificateName := existing.CertificateName
		issueDate := existing.IssueDate   // *time.Time
		expiryDate := existing.ExpiryDate // *time.Time
		certificateFile := existing.CertificateFile
		issuingAuthority := existing.IssuingAuthority
		testID := existing.TestID
		imcaRef := existing.ImcaRef
		imcaD018 := existing.ImcaD018
		maintenanceNotes := existing.MaintenanceNotes

		if input.ComponentID != nil {
			parsedComponentID, err := utils.ParseUUID(*input.ComponentID, "component_id")
			if err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
				return
			}
			componentID = parsedComponentID
		}
		if input.CertificateName != nil {
			certificateName = *input.CertificateName
		}
		if input.IssueDate != nil {
			issueDate = input.IssueDate
		}
		if input.ExpiryDate != nil {
			expiryDate = input.ExpiryDate
		}
		if input.IssuingAuthority != nil {
			issuingAuthority = *input.IssuingAuthority
		}
		if input.TestID != nil {
			parsedTestID, err := utils.ParseUUID(*input.TestID, "test_id")
			if err != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
				return
			}
			testID = parsedTestID
		}
		if input.IMCARef != nil {
			imcaRef = *input.IMCARef
		}
		if input.IMCAD018 != nil {
			imcaD018 = *input.IMCAD018
		}
		if input.MaintenanceNotes != nil {
			maintenanceNotes = *input.MaintenanceNotes
		}

		_, err = queries.GetComponentByID(ctx, componentID)
		if err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "component not found"})
			return
		}

		testType, err := queries.GetTestTypeByID(ctx, testID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "test type not found"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to validate test type"})
			return
		}
		if !testType.RequiresRenewal {
			if input.ExpiryDate != nil {
				c.JSON(http.StatusBadRequest, gin.H{"error": "expiry date must be omitted for one-time test/certificate types"})
				return
			}
			expiryDate = nil
		}
		if testType.RequiresRenewal && issueDate != nil && expiryDate != nil && expiryDate.Before(*issueDate) {
			c.JSON(http.StatusBadRequest, gin.H{"error": "expiry date must be after issue date"})
			return
		}

		newStatus := certificateStatusForRenewalMode(testType.RequiresRenewal, issueDate, expiryDate, existing.Status)

		rows, err := queries.UpdateCertificate(ctx, db.UpdateCertificateParams{
			ExternalNumber:   externalNumber(input.ExternalNumber, existing.ExternalNumber),
			ComponentID:      componentID,
			CertificateName:  certificateName,
			IssueDate:        issueDate,
			ExpiryDate:       expiryDate,
			CertificateFile:  certificateFile,
			IssuingAuthority: issuingAuthority,
			Status:           newStatus,
			TestID:           testID,
			ImcaRef:          imcaRef,
			ImcaD018:         imcaD018,
			MaintenanceNotes: maintenanceNotes,
			CertificateID:    certificateID,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update certificate"})
			return
		}
		if rows == 0 {
			c.JSON(http.StatusNotFound, gin.H{"error": "certificate not found"})
			return
		}

		userID, _ := utils.GetUserIdFromContext(c)
		logger.Log.Info().
			Str("certificate_id", certificateID.String()).
			Str("certificate_name", existing.CertificateName).
			Str("old_status", existing.Status).
			Str("new_status", newStatus).
			Str("updated_by", userID).
			Msg("certificate patched")

		c.JSON(http.StatusOK, gin.H{"message": "certificate updated successfully"})
	}
}

func UploadCertificateFile(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		certificateID, ok := utils.ParseUUIDParam(c, "certificate_id")
		if !ok {
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 30*time.Second)
		defer cancel()

		queries := db.New(pool)

		_, err := queries.GetCertificateByID(ctx, certificateID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "certificate not found"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch certificate"})
			return
		}

		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxCertificateUploadRequestSize)
		file, header, err := c.Request.FormFile("file")
		if err != nil {
			var maxBytesError *http.MaxBytesError
			if errors.As(err, &maxBytesError) {
				c.JSON(http.StatusRequestEntityTooLarge, gin.H{"error": "file too large, maximum size is 10MB"})
				return
			}
			c.JSON(http.StatusBadRequest, gin.H{"error": "file is required"})
			return
		}
		defer file.Close()

		if header.Size > maxCertificateFileSize {
			c.JSON(http.StatusBadRequest, gin.H{"error": "file too large, maximum size is 10MB"})
			return
		}

		allowedTypes := map[string]bool{
			"application/pdf": true,
			"image/jpeg":      true,
			"image/png":       true,
			"image/webp":      true,
		}
		contentType := header.Header.Get("Content-Type")
		if !allowedTypes[contentType] {
			c.JSON(http.StatusBadRequest, gin.H{"error": "invalid file type, only PDF, JPEG, PNG, and WEBP are allowed"})
			return
		}

		competentPersonID, err := utils.ParseUUID(c.PostForm("competent_person_id"), "competent_person_id")
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "competent person is required"})
			return
		}

		competentPerson, err := queries.GetCompetentPersonByID(ctx, competentPersonID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "competent person not found"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to validate competent person"})
			return
		}
		if !competentPerson.Active {
			c.JSON(http.StatusBadRequest, gin.H{"error": "competent person is inactive"})
			return
		}

		competencyCategory, err := queries.GetCompetencyCategoryByID(ctx, competentPerson.CompetencyCategoryID)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to validate competency category"})
			return
		}
		if !competencyCategory.Active {
			c.JSON(http.StatusBadRequest, gin.H{"error": "competency category is inactive"})
			return
		}
		configuredCategoryCount, err := queries.CountCertificateCompetencyCategories(ctx, certificateID)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to validate certificate competency requirements"})
			return
		}
		if configuredCategoryCount > 0 {
			allowedCategoryCount, err := queries.CountCertificateCompetencyCategoryByIDs(ctx, db.CountCertificateCompetencyCategoryByIDsParams{
				CertificateID:        certificateID,
				CompetencyCategoryID: competentPerson.CompetencyCategoryID,
			})
			if err != nil {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to validate certificate competency requirements"})
				return
			}
			if allowedCategoryCount == 0 {
				c.JSON(http.StatusBadRequest, gin.H{"error": "competent person category is not allowed for this certificate"})
				return
			}
		}

		key, err := utils.UploadFile(ctx, file, header)
		if err != nil {
			logger.Log.Error().Err(err).Msg("failed to upload certificate file")
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to upload file"})
			return
		}

		// Compatibility file-only uploads publish their current file and audit together.
		// Renewal dates and approved snapshots belong to the external-renewal endpoint.
		tx, err := pool.Begin(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to begin upload publication"})
			return
		}
		defer tx.Rollback(context.Background())
		queries = db.New(tx)
		rows, err := queries.UpdateCertificateFile(ctx, db.UpdateCertificateFileParams{
			CertificateFile: key,
			CertificateID:   certificateID,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to update certificate file"})
			return
		}
		if rows == 0 {
			c.JSON(http.StatusNotFound, gin.H{"error": "certificate not found"})
			return
		}

		userID, _ := utils.GetUserIdFromContext(c)
		rows, err = queries.CreateCertificateUploadAuditEntry(ctx, db.CreateCertificateUploadAuditEntryParams{
			CertificateID:     certificateID,
			FileKey:           key,
			FileName:          header.Filename,
			UploadedBy:        userID,
			CompetentPersonID: &competentPersonID,
		})
		if err != nil {
			logger.Log.Error().Err(err).Msg("failed to write certificate upload audit log")
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to write upload audit log"})
			return
		}
		if rows == 0 {
			c.JSON(http.StatusNotFound, gin.H{"error": "certificate not found"})
			return
		}

		if err := tx.Commit(ctx); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to publish uploaded certificate"})
			return
		}

		logger.Log.Info().
			Str("certificate_id", certificateID.String()).
			Str("file_key", key).
			Str("uploaded_by", userID).
			Msg("certificate file uploaded")

		c.JSON(http.StatusOK, gin.H{"message": "file uploaded successfully"})
	}
}

func GetCertificateUploadAudit(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		certificateID, ok := utils.ParseUUIDParam(c, "certificate_id")
		if !ok {
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		limit, offset, query := utils.ParsePagination(c)
		queries := db.New(pool)

		auditEntries, err := queries.GetCertificateUploadAuditByCertificateIDPaginated(ctx, db.GetCertificateUploadAuditByCertificateIDPaginatedParams{
			CertificateID: certificateID,
			PageLimit:     limit,
			PageOffset:    offset,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch certificate upload audit"})
			return
		}

		total, err := queries.CountCertificateUploadAuditByCertificateID(ctx, certificateID)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count certificate upload audit"})
			return
		}

		c.JSON(http.StatusOK, dto.PaginatedResponse{
			Data: auditEntries,
			Meta: utils.BuildMeta(query, total),
		})
	}
}

func GetCertificateUploadFile(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		certificateID, ok := utils.ParseUUIDParam(c, "certificate_id")
		if !ok {
			return
		}
		uploadID, ok := utils.ParseUUIDParam(c, "upload_id")
		if !ok {
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		uploadFile, err := db.New(pool).GetCertificateUploadAuditFileByID(ctx, db.GetCertificateUploadAuditFileByIDParams{
			CertificateID: certificateID,
			Uuid:          uploadID,
		})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "upload history entry not found"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch upload history entry"})
			return
		}

		signedURL, err := utils.GenerateSignedURL(ctx, uploadFile.FileKey, uploadFile.FileName)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to generate download URL"})
			return
		}

		c.JSON(http.StatusOK, gin.H{"url": signedURL})
	}
}

func GetCertificateFile(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		certificateID, ok := utils.ParseUUIDParam(c, "certificate_id")
		if !ok {
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		queries := db.New(pool)

		certificate, err := queries.GetCertificateByID(ctx, certificateID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "certificate not found"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch certificate"})
			return
		}

		if certificate.CertificateFile == "" {
			c.JSON(http.StatusNotFound, gin.H{"error": "no file uploaded for this certificate"})
			return
		}

		signedURL, err := utils.GenerateSignedURL(ctx, certificate.CertificateFile, "")
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to generate download URL"})
			return
		}

		c.JSON(http.StatusOK, gin.H{"url": signedURL})
	}
}

func GetCertificatesWithContext(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		limit, offset, query := utils.ParsePagination(c)
		queries := db.New(pool)

		filters := utils.ReadListFilters(c)
		status := filters.Enum("status", "VALID", "EXPIRING_SOON", "EXPIRED", "PENDING")
		testID := filters.UUID("test_id")
		search := filters.Text("search")
		asset := filters.UUID("asset_id")
		component := filters.UUID("component_id")
		category := filters.UUID("category_id")
		if !filters.Valid() {
			return
		}
		now := time.Now()
		certificates, err := queries.SearchCertificatesWithContext(ctx, db.SearchCertificatesWithContextParams{
			FilterStatus: status, FilterTest: testID, SearchText: search, AsOf: now.Format(time.DateOnly), FilterAsset: asset, FilterComponent: component, FilterCategory: category, PageLimit: limit, PageOffset: offset,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch certificates"})
			return
		}
		for i := range certificates {
			certificates[i].Status = currentCertificateStatusAt(certificates[i].Status, certificates[i].ExpiryDate, now)
		}

		total, err := queries.CountSearchCertificatesWithContext(ctx, db.CountSearchCertificatesWithContextParams{FilterStatus: status, FilterTest: testID, SearchText: search, AsOf: now.Format(time.DateOnly), FilterAsset: asset, FilterComponent: component, FilterCategory: category})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count certificates"})
			return
		}

		c.JSON(http.StatusOK, dto.PaginatedResponse{
			Data: certificates,
			Meta: utils.BuildMeta(query, total),
		})
	}
}

func GetCertificatesReportPDF(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 30*time.Second)
		defer cancel()

		queries := db.New(pool)

		total, err := queries.CountAllCertificatesWithContext(ctx)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count certificates"})
			return
		}

		var certificates []db.GetAllCertificatesWithContextPaginatedRow
		if total > 0 {
			limit := int32(total)
			if total > math.MaxInt32 {
				limit = math.MaxInt32
			}
			certificates, err = queries.GetAllCertificatesWithContextPaginated(ctx, db.GetAllCertificatesWithContextPaginatedParams{
				Limit:  limit,
				Offset: 0,
			})
			if err != nil {
				c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch certificates"})
				return
			}
			for i := range certificates {
				certificates[i].Status = currentCertificateStatus(certificates[i].Status, certificates[i].ExpiryDate)
			}
		}

		generatedAt := time.Now()
		reportRows := make([]utils.CertificateReportRow, 0, len(certificates))
		for _, certificate := range certificates {
			// skip pending certificates from report — they have no real data
			if certificate.Status == "PENDING" {
				continue
			}

			issueDateStr := ""
			if certificate.IssueDate != nil {
				issueDateStr = certificate.IssueDate.Format("2006-01-02")
			}
			expiryDateStr := ""
			if certificate.ExpiryDate != nil {
				expiryDateStr = certificate.ExpiryDate.Format("2006-01-02")
			}

			reportRows = append(reportRows, utils.CertificateReportRow{
				CertificateName:    certificate.CertificateName,
				CertificateID:      certificate.CertificateID.String(),
				ComponentName:      certificate.ComponentName,
				ComponentID:        certificate.ComponentID.String(),
				AssetName:          certificate.AssetName,
				AssetID:            certificate.AssetID.String(),
				LastInspectionDate: issueDateStr,
				NextInspectionDate: expiryDateStr,
				Status:             certificate.Status,
				IssuingAuthority:   certificate.IssuingAuthority,
			})
		}

		pdfBytes, err := utils.BuildCertificateReportPDF(generatedAt, reportRows)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to generate certificate report"})
			return
		}

		userID, _ := utils.GetUserIdFromContext(c)
		logger.Log.Info().
			Str("generated_by", userID).
			Int("certificate_count", len(reportRows)).
			Msg("certificate report generated")

		filename := fmt.Sprintf("certificate-report-%s.pdf", generatedAt.Format("20060102-150405"))
		c.Header("Content-Type", "application/pdf")
		c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=\"%s\"", filename))
		c.Data(http.StatusOK, "application/pdf", pdfBytes)
	}
}

func GetAssetComponentCertificateSheetPDF(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		assetID, ok := utils.ParseUUIDParam(c, "asset_id")
		if !ok {
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 30*time.Second)
		defer cancel()

		queries := db.New(pool)

		asset, err := queries.GetAssetByID(ctx, assetID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				c.JSON(http.StatusNotFound, gin.H{"error": "asset not found"})
				return
			}
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch asset"})
			return
		}

		rows, err := queries.GetAssetComponentCertificateSheetRows(ctx, assetID)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch asset certificate sheet rows"})
			return
		}

		reportRows := make([]utils.AssetCertificateSheetRow, 0, len(rows))
		for _, row := range rows {
			issueDateStr := ""
			if row.IssueDate != nil {
				issueDateStr = row.IssueDate.Format("2006-01-02")
			}
			expiryDateStr := ""
			status := row.CertificateStatus
			if row.ExpiryDate != nil {
				expiryDateStr = row.ExpiryDate.Format("2006-01-02")
				status = computeCertificateStatus(*row.ExpiryDate)
			}
			if row.CertificateNumber == "" {
				status = "NO_CERTIFICATE"
			} else if status == "" {
				status = "PENDING"
			}

			reportRows = append(reportRows, utils.AssetCertificateSheetRow{
				ComponentName:         row.ComponentName,
				ComponentID:           row.ComponentDisplayID,
				ComponentSerialNumber: row.ComponentSerialNumber,
				CertificateNumber:     row.CertificateNumber,
				IssueDate:             issueDateStr,
				ExpiryDate:            expiryDateStr,
				IMCAD018Details:       row.ImcaD018,
				TestType:              row.TestType,
				Status:                status,
			})
		}

		generatedAt := time.Now()
		pdfBytes, err := utils.BuildAssetCertificateSheetPDF(generatedAt, asset.Name, asset.DisplayID, reportRows)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to generate asset certificate sheet"})
			return
		}

		userID, _ := utils.GetUserIdFromContext(c)
		logger.Log.Info().
			Str("generated_by", userID).
			Str("asset_id", assetID.String()).
			Int("row_count", len(reportRows)).
			Msg("asset component certificate sheet generated")

		filename := fmt.Sprintf("asset-%s-certificate-sheet-%s.pdf", asset.DisplayID, generatedAt.Format("20060102-150405"))
		c.Header("Content-Type", "application/pdf")
		c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=\"%s\"", filename))
		c.Data(http.StatusOK, "application/pdf", pdfBytes)
	}
}

func SearchTestTypes(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()
		limit, offset, page := utils.ParsePagination(c)
		filters := utils.ReadListFilters(c)
		search := filters.Text("search")
		if !filters.Valid() {
			return
		}
		queries := db.New(pool)
		rows, err := queries.SearchTestTypes(ctx, db.SearchTestTypesParams{SearchText: search, PageLimit: limit, PageOffset: offset})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Could not search this list."})
			return
		}
		total, err := queries.CountSearchTestTypes(ctx, search)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Could not count matching results."})
			return
		}
		c.JSON(http.StatusOK, dto.PaginatedResponse{Data: rows, Meta: utils.BuildMeta(page, total)})
	}
}
