package controllers

import (
	"context"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/dto"
	"github.com/maisarasherif/asset-management-system/ams-server/utils"
	"github.com/riverqueue/river"
)

func notificationExpiryDate(day pgtype.Date) *time.Time {
	if !day.Valid {
		return nil
	}
	return &day.Time
}

func GetCertificateNotificationTasks(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		limit, offset, query := utils.ParsePagination(c)
		queries := db.New(pool)

		filters := utils.ReadListFilters(c)
		search := filters.Text("search")
		filterSource := filters.Enum("source_type", "certificate_expiry", "routine_maintenance", "hr_admin_compliance_expiry")
		filterChannel := filters.Enum("channel", "EMAIL", "CLICKUP")
		filterStatus := filters.Enum("status", "PENDING", "SENT", "FAILED", "SKIPPED")
		if !filters.Valid() {
			return
		}

		tasks, err := queries.GetCertificateNotificationDeliveriesPaginated(ctx, db.GetCertificateNotificationDeliveriesPaginatedParams{
			SearchText: search, FilterSource: filterSource, FilterChannel: filterChannel, FilterStatus: filterStatus,
			Limit:  limit,
			Offset: offset,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch certificate notification tasks"})
			return
		}

		total, err := queries.CountCertificateNotificationDeliveries(ctx, db.CountCertificateNotificationDeliveriesParams{SearchText: search, FilterSource: filterSource, FilterChannel: filterChannel, FilterStatus: filterStatus})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count certificate notification tasks"})
			return
		}

		response := make([]dto.CertificateNotificationTaskResponse, len(tasks))
		for i, task := range tasks {
			sentAt := time.Time{}
			if task.SentAt != nil {
				sentAt = *task.SentAt
			}
			response[i] = dto.CertificateNotificationTaskResponse{
				TaskID:               task.TaskID.String(),
				DisplayID:            task.DisplayID,
				SourceType:           task.SourceType,
				SourceID:             task.SourceID,
				SourceDisplayID:      task.SourceDisplayID,
				SourceName:           task.SourceName,
				CertificateID:        task.CertificateID,
				CertificateDisplayID: task.CertificateDisplayID,
				CertificateName:      task.CertificateName,
				ExpiryDate:           notificationExpiryDate(task.OriginalExpiryDate),
				ComponentID:          task.ComponentID,
				ComponentDisplayID:   task.ComponentDisplayID,
				ComponentName:        task.ComponentName,
				AssetID:              task.AssetID,
				AssetDisplayID:       task.AssetDisplayID,
				AssetName:            task.AssetName,
				Type:                 task.Type,
				Tier:                 task.Tier,
				Status:               task.Status,
				ExternalTaskID:       task.ExternalTaskID,
				IdempotencyKey:       task.IdempotencyKey,
				SentAt:               sentAt,
			}
		}

		c.JSON(http.StatusOK, dto.PaginatedResponse{
			Data: response,
			Meta: utils.BuildMeta(query, total),
		})
	}
}

func GetHRAdminNotificationTasks(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		limit, offset, query := utils.ParsePagination(c)
		queries := db.New(pool)

		filters := utils.ReadListFilters(c)
		search := filters.Text("search")
		filterSource := filters.Enum("source_type", "certificate_expiry", "routine_maintenance", "hr_admin_compliance_expiry")
		filterChannel := filters.Enum("channel", "EMAIL", "CLICKUP")
		filterStatus := filters.Enum("status", "PENDING", "SENT", "FAILED", "SKIPPED")
		if !filters.Valid() {
			return
		}

		tasks, err := queries.GetHRAdminNotificationDeliveriesPaginated(ctx, db.GetHRAdminNotificationDeliveriesPaginatedParams{
			SearchText: search, FilterSource: filterSource, FilterChannel: filterChannel, FilterStatus: filterStatus,
			Limit:  limit,
			Offset: offset,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch HR/Admin notification tasks"})
			return
		}

		total, err := queries.CountHRAdminNotificationDeliveries(ctx, db.CountHRAdminNotificationDeliveriesParams{SearchText: search, FilterSource: filterSource, FilterChannel: filterChannel, FilterStatus: filterStatus})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count HR/Admin notification tasks"})
			return
		}

		response := make([]dto.CertificateNotificationTaskResponse, len(tasks))
		for i, task := range tasks {
			sentAt := time.Time{}
			if task.SentAt != nil {
				sentAt = *task.SentAt
			}
			response[i] = dto.CertificateNotificationTaskResponse{
				TaskID:               task.TaskID.String(),
				DisplayID:            task.DisplayID,
				SourceType:           task.SourceType,
				SourceID:             task.SourceID,
				SourceDisplayID:      task.SourceDisplayID,
				SourceName:           task.SourceName,
				CertificateID:        task.CertificateID,
				CertificateDisplayID: task.CertificateDisplayID,
				CertificateName:      task.CertificateName,
				ExpiryDate:           notificationExpiryDate(task.OriginalExpiryDate),
				ComponentID:          task.ComponentID,
				ComponentDisplayID:   task.ComponentDisplayID,
				ComponentName:        task.ComponentName,
				AssetID:              task.AssetID,
				AssetDisplayID:       task.AssetDisplayID,
				AssetName:            task.AssetName,
				Type:                 task.Type,
				Tier:                 task.Tier,
				Status:               task.Status,
				ExternalTaskID:       task.ExternalTaskID,
				IdempotencyKey:       task.IdempotencyKey,
				SentAt:               sentAt,
			}
		}

		c.JSON(http.StatusOK, dto.PaginatedResponse{
			Data: response,
			Meta: utils.BuildMeta(query, total),
		})
	}
}

func GetCertificateNotificationFailures(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		limit, offset, query := utils.ParsePagination(c)
		queries := db.New(pool)

		filters := utils.ReadListFilters(c)
		search := filters.Text("search")
		filterSource := filters.Enum("source_type", "certificate_expiry", "routine_maintenance", "hr_admin_compliance_expiry")
		filterChannel := filters.Enum("channel", "EMAIL", "CLICKUP")
		filterStatus := filters.Enum("status", "PENDING", "SENT", "FAILED", "SKIPPED")
		if !filters.Valid() {
			return
		}

		failures, err := queries.GetCertificateNotificationDeliveryFailuresPaginated(ctx, db.GetCertificateNotificationDeliveryFailuresPaginatedParams{
			SearchText: search, FilterSource: filterSource, FilterChannel: filterChannel, FilterStatus: filterStatus,
			Limit:  limit,
			Offset: offset,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch certificate notification failures"})
			return
		}

		total, err := queries.CountCertificateNotificationDeliveryFailures(ctx, db.CountCertificateNotificationDeliveryFailuresParams{SearchText: search, FilterSource: filterSource, FilterChannel: filterChannel, FilterStatus: filterStatus})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count certificate notification failures"})
			return
		}

		response := make([]dto.CertificateNotificationFailureResponse, len(failures))
		for i, failure := range failures {
			failedAt := time.Time{}
			if failure.FailedAt != nil {
				failedAt = *failure.FailedAt
			}
			response[i] = dto.CertificateNotificationFailureResponse{
				ID:                   failure.ID.String(),
				SourceType:           failure.SourceType,
				SourceID:             failure.SourceID,
				SourceDisplayID:      failure.SourceDisplayID,
				SourceName:           failure.SourceName,
				CertificateID:        failure.CertificateID,
				CertificateDisplayID: failure.CertificateDisplayID,
				CertificateName:      failure.CertificateName,
				ExpiryDate:           notificationExpiryDate(failure.OriginalExpiryDate),
				ComponentID:          failure.ComponentID,
				ComponentDisplayID:   failure.ComponentDisplayID,
				ComponentName:        failure.ComponentName,
				AssetID:              failure.AssetID,
				AssetDisplayID:       failure.AssetDisplayID,
				AssetName:            failure.AssetName,
				IdempotencyKey:       failure.IdempotencyKey,
				Channel:              failure.Channel,
				Tier:                 failure.Tier,
				ErrorMessage:         failure.ErrorMessage,
				FailedAt:             failedAt,
			}
		}

		c.JSON(http.StatusOK, dto.PaginatedResponse{
			Data: response,
			Meta: utils.BuildMeta(query, total),
		})
	}
}

func GetHRAdminNotificationFailures(pool *pgxpool.Pool) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		defer cancel()

		limit, offset, query := utils.ParsePagination(c)
		queries := db.New(pool)

		filters := utils.ReadListFilters(c)
		search := filters.Text("search")
		filterSource := filters.Enum("source_type", "certificate_expiry", "routine_maintenance", "hr_admin_compliance_expiry")
		filterChannel := filters.Enum("channel", "EMAIL", "CLICKUP")
		filterStatus := filters.Enum("status", "PENDING", "SENT", "FAILED", "SKIPPED")
		if !filters.Valid() {
			return
		}

		failures, err := queries.GetHRAdminNotificationDeliveryFailuresPaginated(ctx, db.GetHRAdminNotificationDeliveryFailuresPaginatedParams{
			SearchText: search, FilterSource: filterSource, FilterChannel: filterChannel, FilterStatus: filterStatus,
			Limit:  limit,
			Offset: offset,
		})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to fetch HR/Admin notification failures"})
			return
		}

		total, err := queries.CountHRAdminNotificationDeliveryFailures(ctx, db.CountHRAdminNotificationDeliveryFailuresParams{SearchText: search, FilterSource: filterSource, FilterChannel: filterChannel, FilterStatus: filterStatus})
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "failed to count HR/Admin notification failures"})
			return
		}

		response := make([]dto.CertificateNotificationFailureResponse, len(failures))
		for i, failure := range failures {
			failedAt := time.Time{}
			if failure.FailedAt != nil {
				failedAt = *failure.FailedAt
			}
			response[i] = dto.CertificateNotificationFailureResponse{
				ID:                   failure.ID.String(),
				SourceType:           failure.SourceType,
				SourceID:             failure.SourceID,
				SourceDisplayID:      failure.SourceDisplayID,
				SourceName:           failure.SourceName,
				CertificateID:        failure.CertificateID,
				CertificateDisplayID: failure.CertificateDisplayID,
				CertificateName:      failure.CertificateName,
				ExpiryDate:           notificationExpiryDate(failure.OriginalExpiryDate),
				ComponentID:          failure.ComponentID,
				ComponentDisplayID:   failure.ComponentDisplayID,
				ComponentName:        failure.ComponentName,
				AssetID:              failure.AssetID,
				AssetDisplayID:       failure.AssetDisplayID,
				AssetName:            failure.AssetName,
				IdempotencyKey:       failure.IdempotencyKey,
				Channel:              failure.Channel,
				Tier:                 failure.Tier,
				ErrorMessage:         failure.ErrorMessage,
				FailedAt:             failedAt,
			}
		}

		c.JSON(http.StatusOK, dto.PaginatedResponse{
			Data: response,
			Meta: utils.BuildMeta(query, total),
		})
	}
}

func RunCertificateExpiryScheduler(pool *pgxpool.Pool, riverClient *river.Client[pgx.Tx]) gin.HandlerFunc {
	return func(c *gin.Context) {
		processed, err := utils.RunExpiryCheck(c.Request.Context(), pool, riverClient)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Scan incomplete. Could not load certificate expiry candidates.", "summary": processed})
			return
		}

		c.JSON(http.StatusOK, gin.H{
			"message": processed.Message("certificate expiry scheduler run completed"), "summary": processed, "processed_certificates": processed.Eligible,
		})
	}
}

func RunHRAdminReminderScheduler(pool *pgxpool.Pool, riverClient *river.Client[pgx.Tx]) gin.HandlerFunc {
	return func(c *gin.Context) {
		processed, err := utils.RunHRAdminReminderCheck(c.Request.Context(), pool, riverClient)
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Scan incomplete. Could not load HR/Admin reminder candidates.", "summary": processed})
			return
		}

		c.JSON(http.StatusOK, gin.H{
			"message": processed.Message("HR/Admin reminder scheduler run completed"), "summary": processed, "processed_records": processed.Eligible,
		})
	}
}
