package utils

import (
	"context"
	"errors"
	"fmt"
	"net/mail"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/logger"
	"github.com/riverqueue/river"
)

const (
	NotificationEmailKind   = "notification_email"
	NotificationClickUpKind = "notification_clickup"

	NotificationSourceCertificateExpiry  = "certificate_expiry"
	NotificationSourceRoutineMaintenance = "routine_maintenance"
	NotificationSourceHRAdminCompliance  = "hr_admin_compliance_expiry"

	NotificationChannelEmail   = "EMAIL"
	NotificationChannelClickUp = "CLICKUP"
)

type NotificationDeliveryParams struct {
	SourceType         string
	SourceID           uuid.UUID
	Channel            string
	Tier               string
	IdempotencyKey     string
	OriginalExpiryDate string
	Tags               []string
}

type NotificationEmailArgs struct {
	DeliveryID     string `json:"delivery_id"`
	SourceType     string `json:"source_type"`
	SourceID       string `json:"source_id"`
	IdempotencyKey string `json:"idempotency_key"`
	ToAddress      string `json:"to_address"`
	Subject        string `json:"subject"`
	Body           string `json:"body"`
}

func (NotificationEmailArgs) Kind() string {
	return NotificationEmailKind
}

type NotificationClickUpArgs struct {
	DeliveryID     string    `json:"delivery_id"`
	SourceType     string    `json:"source_type"`
	SourceID       string    `json:"source_id"`
	IdempotencyKey string    `json:"idempotency_key"`
	Name           string    `json:"name"`
	Description    string    `json:"description"`
	Priority       int       `json:"priority"`
	DueAt          time.Time `json:"due_at"`
	ListID         string    `json:"list_id,omitempty"`
	Assignees      []int64   `json:"assignees,omitempty"`
}

func (NotificationClickUpArgs) Kind() string {
	return NotificationClickUpKind
}

type NotificationEmailWorker struct {
	river.WorkerDefaults[NotificationEmailArgs]
	pool *pgxpool.Pool
}

func (w *NotificationEmailWorker) Work(ctx context.Context, job *river.Job[NotificationEmailArgs]) error {
	if skip, err := skipArchivedCertificateReminder(ctx, w.pool, job.Args.SourceType, job.Args.SourceID, job.Args.DeliveryID); skip || err != nil {
		return err
	}
	deliveryID, err := uuid.Parse(job.Args.DeliveryID)
	if err != nil {
		return fmt.Errorf("invalid notification delivery id in email job: %w", err)
	}

	queries := db.New(w.pool)
	recipients, err := notificationEmailRecipients(ctx, job.Args, queries.GetProductNotificationConfiguration)
	if err != nil {
		w.recordEmailDeliveryFailure(ctx, job, err)
		return err
	}
	if len(recipients) == 0 {
		return queries.MarkHRAdminEmailWithoutRecipientsSkipped(ctx, deliveryID)
	}
	if err := sendHTMLMailToRecipients(recipients, job.Args.Subject, job.Args.Body); err != nil {
		w.recordEmailDeliveryFailure(ctx, job, err)
		return fmt.Errorf("notification email delivery failed: %w", err)
	}
	if err := finalizeNotificationDelivery(ctx, queries.MarkNotificationDeliverySent, deliveryID, "", "email"); err != nil {
		return err
	}

	logger.Log.Info().
		Str("delivery_id", job.Args.DeliveryID).
		Str("source_type", job.Args.SourceType).
		Str("source_id", job.Args.SourceID).
		Str("key", job.Args.IdempotencyKey).
		Str("channel", NotificationChannelEmail).
		Int64("river_job_id", job.ID).
		Msg("notification email sent")

	return nil
}

func notificationEmailRecipients(
	ctx context.Context,
	args NotificationEmailArgs,
	getConfig func(context.Context, string) (db.GetProductNotificationConfigurationRow, error),
) ([]string, error) {
	if args.SourceType != NotificationSourceHRAdminCompliance {
		return []string{args.ToAddress}, nil
	}
	config, err := getConfig(ctx, "HR_ADMIN")
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("failed to load current HR/Admin email recipients: %w", err)
	}
	return ParseHRAdminEmailRecipients(config.EmailRecipients)
}

// ParseHRAdminEmailRecipients validates the comma-separated mailbox list used by HR/Admin.
func ParseHRAdminEmailRecipients(list string) ([]string, error) {
	var recipients []string
	for _, value := range strings.Split(list, ",") {
		value = strings.TrimSpace(value)
		if value == "" {
			continue
		}
		address, err := mail.ParseAddress(value)
		if err != nil || address.Address != value {
			return nil, fmt.Errorf("Check email recipient %q.", value)
		}
		recipients = append(recipients, value)
	}
	return recipients, nil
}

func (w *NotificationEmailWorker) recordEmailDeliveryFailure(ctx context.Context, job *river.Job[NotificationEmailArgs], sendErr error) {
	recordNotificationDeliveryFailure(ctx, w.pool, job.Args.DeliveryID, job.Args.SourceType, job.Args.SourceID, job.Args.IdempotencyKey, NotificationChannelEmail, job.Attempt, job.MaxAttempts, sendErr)
}

type NotificationClickUpWorker struct {
	river.WorkerDefaults[NotificationClickUpArgs]
	pool *pgxpool.Pool
}

func (w *NotificationClickUpWorker) Work(ctx context.Context, job *river.Job[NotificationClickUpArgs]) error {
	if skip, err := skipArchivedCertificateReminder(ctx, w.pool, job.Args.SourceType, job.Args.SourceID, job.Args.DeliveryID); skip || err != nil {
		return err
	}
	assignees := job.Args.Assignees
	if assignees == nil {
		assignees = clickUpAssignees()
	}

	externalID, err := CreateClickUpTaskFromPayloadForList(clickUpTask{
		Name:        job.Args.Name,
		Description: job.Args.Description,
		Priority:    job.Args.Priority,
		DueDate:     job.Args.DueAt.UnixMilli(),
		DueDateTime: false,
		Assignees:   assignees,
	}, job.Args.ListID)
	if err != nil {
		w.recordClickUpDeliveryFailure(ctx, job, err)
		return fmt.Errorf("notification ClickUp task creation failed: %w", err)
	}

	deliveryID, err := uuid.Parse(job.Args.DeliveryID)
	if err != nil {
		return fmt.Errorf("invalid notification delivery id in ClickUp job: %w", err)
	}

	queries := db.New(w.pool)
	if err := finalizeNotificationDelivery(ctx, queries.MarkNotificationDeliverySent, deliveryID, externalID, "ClickUp"); err != nil {
		return err
	}

	logger.Log.Info().
		Str("delivery_id", job.Args.DeliveryID).
		Str("source_type", job.Args.SourceType).
		Str("source_id", job.Args.SourceID).
		Str("key", job.Args.IdempotencyKey).
		Str("channel", NotificationChannelClickUp).
		Str("external_id", externalID).
		Int64("river_job_id", job.ID).
		Msg("notification ClickUp task created")

	return nil
}

func skipArchivedCertificateReminder(ctx context.Context, pool *pgxpool.Pool, source, sourceID, deliveryID string) (bool, error) {
	if source != NotificationSourceCertificateExpiry {
		return false, nil
	}
	id, err := uuid.Parse(sourceID)
	if err != nil {
		return false, fmt.Errorf("invalid certificate id in reminder: %w", err)
	}
	q := db.New(pool)
	active, err := q.CertificateReminderIsActive(ctx, id)
	if err != nil || active {
		return false, err
	}
	delivery, err := uuid.Parse(deliveryID)
	if err != nil {
		return false, fmt.Errorf("invalid archived certificate reminder delivery id: %w", err)
	}
	return true, q.MarkArchivedCertificateReminderSkipped(ctx, delivery)
}

func (w *NotificationClickUpWorker) recordClickUpDeliveryFailure(ctx context.Context, job *river.Job[NotificationClickUpArgs], sendErr error) {
	recordNotificationDeliveryFailure(ctx, w.pool, job.Args.DeliveryID, job.Args.SourceType, job.Args.SourceID, job.Args.IdempotencyKey, NotificationChannelClickUp, job.Attempt, job.MaxAttempts, sendErr)
}

func finalizeNotificationDelivery(ctx context.Context, markSent func(context.Context, db.MarkNotificationDeliverySentParams) error, id uuid.UUID, externalID, channel string) error {
	if err := markSent(ctx, db.MarkNotificationDeliverySentParams{DeliveryID: id, ExternalID: externalID}); err != nil {
		return fmt.Errorf("failed to finalize notification %s delivery: %w", channel, err)
	}
	return nil
}

func recordNotificationDeliveryFailure(ctx context.Context, pool *pgxpool.Pool, deliveryIDRaw, sourceType, sourceIDRaw, key, channel string, attempt, maxAttempts int, sendErr error) {
	deliveryID, err := uuid.Parse(deliveryIDRaw)
	if err != nil {
		logger.Log.Error().Err(err).Str("delivery_id", deliveryIDRaw).Msg("failed to parse notification delivery id")
		return
	}

	queries := db.New(pool)
	if attempt >= maxAttempts {
		err = queries.MarkNotificationDeliveryFailed(ctx, db.MarkNotificationDeliveryFailedParams{
			DeliveryID:   deliveryID,
			ErrorMessage: sendErr.Error(),
		})
	} else {
		err = queries.MarkNotificationDeliveryAttemptFailure(ctx, db.MarkNotificationDeliveryAttemptFailureParams{
			DeliveryID:   deliveryID,
			ErrorMessage: sendErr.Error(),
		})
	}
	if err != nil {
		logger.Log.Error().Err(err).Str("delivery_id", deliveryIDRaw).Msg("failed to record notification delivery failure")
	}

	logger.Log.Error().
		Err(sendErr).
		Str("delivery_id", deliveryIDRaw).
		Str("source_type", sourceType).
		Str("source_id", sourceIDRaw).
		Str("key", key).
		Str("channel", channel).
		Int("attempt", attempt).
		Int("max_attempts", maxAttempts).
		Msg("notification delivery failed")
}

func claimNotificationDelivery(ctx context.Context, queries *db.Queries, delivery NotificationDeliveryParams) (uuid.UUID, error) {
	var expiry pgtype.Date
	if delivery.OriginalExpiryDate != "" {
		day, err := time.Parse(time.DateOnly, delivery.OriginalExpiryDate)
		if err != nil {
			return uuid.Nil, fmt.Errorf("parse original notification expiry: %w", err)
		}
		expiry = pgtype.Date{Time: day, Valid: true}
	}
	row, err := queries.ClaimNotificationDelivery(ctx, db.ClaimNotificationDeliveryParams{
		SourceType: delivery.SourceType, SourceID: delivery.SourceID, Channel: delivery.Channel,
		Tier: delivery.Tier, IdempotencyKey: delivery.IdempotencyKey, OriginalExpiryDate: expiry,
	})
	return row.DeliveryID, err
}

// RecordNotificationConfigurationFailure participates in the caller's transaction.
func RecordNotificationConfigurationFailure(ctx context.Context, queries *db.Queries, delivery NotificationDeliveryParams, reason string) (bool, error) {
	id, err := claimNotificationDelivery(ctx, queries, delivery)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	err = queries.MarkNotificationDeliveryFailed(ctx, db.MarkNotificationDeliveryFailedParams{DeliveryID: id, ErrorMessage: reason})
	return err == nil, err
}

func EnqueueNotificationEmailTx(ctx context.Context, tx pgx.Tx, riverClient *river.Client[pgx.Tx], delivery NotificationDeliveryParams, args NotificationEmailArgs) (bool, error) {
	if err := validateNotificationDelivery(delivery, NotificationChannelEmail); err != nil {
		return false, err
	}
	if riverClient == nil {
		return false, fmt.Errorf("River client is not configured")
	}

	deliveryID, err := claimNotificationDelivery(ctx, db.New(tx), delivery)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}

	args.DeliveryID = deliveryID.String()
	args.SourceType = delivery.SourceType
	args.SourceID = delivery.SourceID.String()
	args.IdempotencyKey = delivery.IdempotencyKey

	_, err = riverClient.InsertTx(ctx, tx, args, &river.InsertOpts{
		MaxAttempts: 5,
		Queue:       PasswordResetQueue,
		Tags:        delivery.Tags,
	})
	return true, err
}

func EnqueueNotificationClickUpTx(ctx context.Context, tx pgx.Tx, riverClient *river.Client[pgx.Tx], delivery NotificationDeliveryParams, args NotificationClickUpArgs) (bool, error) {
	if err := validateNotificationDelivery(delivery, NotificationChannelClickUp); err != nil {
		return false, err
	}
	if riverClient == nil {
		return false, fmt.Errorf("River client is not configured")
	}

	deliveryID, err := claimNotificationDelivery(ctx, db.New(tx), delivery)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}

	args.DeliveryID = deliveryID.String()
	args.SourceType = delivery.SourceType
	args.SourceID = delivery.SourceID.String()
	args.IdempotencyKey = delivery.IdempotencyKey

	_, err = riverClient.InsertTx(ctx, tx, args, &river.InsertOpts{
		MaxAttempts: 5,
		Queue:       PasswordResetQueue,
		Tags:        delivery.Tags,
	})
	return true, err
}

func validateNotificationDelivery(delivery NotificationDeliveryParams, expectedChannel string) error {
	if delivery.SourceType == "" {
		return fmt.Errorf("notification source type is required")
	}
	if delivery.SourceID == uuid.Nil {
		return fmt.Errorf("notification source id is required")
	}
	if delivery.Channel != expectedChannel {
		return fmt.Errorf("notification channel must be %s", expectedChannel)
	}
	if delivery.IdempotencyKey == "" {
		return fmt.Errorf("notification idempotency key is required")
	}
	return nil
}
