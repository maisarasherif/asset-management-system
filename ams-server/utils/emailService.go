package utils

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/logger"
	"github.com/riverqueue/river"
	"github.com/robfig/cron/v3"
	"gopkg.in/gomail.v2"
)

var certificateNotificationLocation = time.FixedZone("UTC+4", 4*60*60)

type NotificationTier struct {
	Name      string
	MaxDays   int
	Label     string
	EmailText string
}

var notificationTiers = []NotificationTier{
	{Name: "expired", MaxDays: -1, Label: "Expired", EmailText: "has expired"},
	{Name: "1d", MaxDays: 1, Label: "less than 1 day", EmailText: "is expiring in less than 1 day"},
	{Name: "7d", MaxDays: 7, Label: "less than 7 days", EmailText: "is expiring in less than 7 days"},
	{Name: "30d", MaxDays: 30, Label: "less than 30 days", EmailText: "is expiring in less than 30 days"},
}

func CertificateExpiryEmailMessage(recipientName, assetName, componentName, certificateName, expiryDate, tierLabel, timingText string) (string, string) {
	subject := fmt.Sprintf("[%s] Certificate Expiry Alert - %s", tierLabel, certificateName)
	body := fmt.Sprintf(`
		<html>
		<body>
			<h2>Certificate Expiry Alert</h2>
			<p>Dear %s,</p>
			<p>This is an automated notification that the following certificate %s:</p>
			<ul>
				<li><strong>Asset:</strong> %s</li>
				<li><strong>Component:</strong> %s</li>
				<li><strong>Certificate:</strong> %s</li>
				<li><strong>Expiry Date:</strong> %s</li>
			</ul>
			<p>Please take necessary action to renew this certificate.</p>
			<br>
			<p>Best regards,<br>Asset Management System</p>
		</body>
		</html>
	`, recipientName, timingText, assetName, componentName, certificateName, expiryDate)

	return subject, body
}

func SendHTMLMail(recipientEmail, subject, body string) error {
	return sendHTMLMailToRecipients([]string{recipientEmail}, subject, body)
}

func sendHTMLMailToRecipients(recipients []string, subject, body string) error {
	smtpHost := os.Getenv("SMTP_HOST")
	smtpPortStr := os.Getenv("SMTP_PORT")
	smtpUser := os.Getenv("SMTP_USER")
	smtpPassword := os.Getenv("SMTP_PASSWORD")
	fromEmail := os.Getenv("FROM_EMAIL")

	if smtpHost == "" || smtpPortStr == "" || smtpUser == "" || smtpPassword == "" || fromEmail == "" {
		return fmt.Errorf("SMTP configuration is incomplete")
	}

	smtpPort, err := strconv.Atoi(smtpPortStr)
	if err != nil {
		return fmt.Errorf("invalid SMTP port: %v", err)
	}

	m := gomail.NewMessage()
	m.SetHeader("From", fromEmail)
	m.SetHeader("To", recipients...)
	m.SetHeader("Subject", subject)
	m.SetBody("text/html", body)

	d := gomail.NewDialer(smtpHost, smtpPort, smtpUser, smtpPassword)
	if err := d.DialAndSend(m); err != nil {
		return fmt.Errorf("failed to send email: %v", err)
	}

	return nil
}

func notifyExpiring(result *ScanResult, ctx context.Context, pool *pgxpool.Pool, riverClient *river.Client[pgx.Tx], cert db.GetExpiringCertificatesWithContextRow, recipientEmail, recipientName string, now time.Time) {
	if cert.ExpiryDate == nil {
		logger.Log.Warn().
			Str("certificate_id", cert.CertificateID.String()).
			Str("certificate", cert.CertificateName).
			Msg("certificate has no expiry date, skipping expiry notification")
		return
	}

	// AMS stores the printed date in UTC. Only the scan clock follows Dubai time.
	expiryDay := cert.ExpiryDate.UTC().Truncate(24 * time.Hour)
	daysUntilExpiry := daysUntilCertificateExpiry(expiryDay, now)
	tier, ok := notificationTierForDays(daysUntilExpiry)
	if !ok {
		return
	}

	result.Eligible++
	expiryStr := expiryDay.Format(time.DateOnly)
	if riverClient == nil {
		result.add(recordCertificateNotificationConfigFailure(ctx, pool, cert, tier, expiryStr, NotificationChannelEmail, "River client is not configured"))
		if clickUpConfigured() {
			result.add(recordCertificateNotificationConfigFailure(ctx, pool, cert, tier, expiryStr, NotificationChannelClickUp, "River client is not configured"))
		}
		return
	}

	if strings.TrimSpace(recipientEmail) == "" {
		logger.Log.Warn().
			Str("certificate_id", cert.CertificateID.String()).
			Str("certificate", cert.CertificateName).
			Str("tier", tier.Name).
			Msg("ALERT_RECIPIENT_EMAIL not set, skipping expiry email")
		result.add(recordCertificateNotificationConfigFailure(ctx, pool, cert, tier, expiryStr, NotificationChannelEmail, "ALERT_RECIPIENT_EMAIL not set"))
	} else {
		result.add(enqueueEmailNotification(ctx, pool, riverClient, cert, recipientEmail, recipientName, tier, expiryStr))
	}

	if result.cancelled(ctx) {
		return
	}
	if !clickUpConfigured() {
		logger.Log.Debug().Msg("ClickUp disabled")
		recordCertificateNotificationConfigFailure(ctx, pool, cert, tier, expiryStr, NotificationChannelClickUp, "CLICKUP_API_TOKEN or CLICKUP_LIST_ID not set")
		return
	}

	result.add(enqueueClickUpNotification(ctx, pool, riverClient, cert, tier, expiryStr))
}

func recordCertificateNotificationConfigFailure(parent context.Context, pool *pgxpool.Pool, cert db.GetExpiringCertificatesWithContextRow, tier NotificationTier, expiryStr, channel, errorMessage string) deliveryOutcome {
	ctx, cancel := context.WithTimeout(parent, 60*time.Second)
	defer cancel()

	key := buildIdempotencyKey(cert.CertificateID.String(), expiryStr, tier.Name, channel)
	tx, err := pool.Begin(ctx)
	if err != nil {
		logger.Log.Error().Err(err).Str("key", key).Msg("failed to begin certificate expiry notification failure transaction")
		return deliveryFailed
	}
	defer tx.Rollback(ctx)

	queries := db.New(tx)
	delivery, err := queries.ClaimNotificationDelivery(ctx, db.ClaimNotificationDeliveryParams{
		SourceType:     NotificationSourceCertificateExpiry,
		SourceID:       cert.CertificateID,
		Channel:        channel,
		Tier:           tier.Name,
		IdempotencyKey: key,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return deliverySkipped
	}
	if err != nil {
		logger.Log.Error().Err(err).Str("key", key).Msg("failed to claim certificate expiry failed notification delivery")
		return deliveryFailed
	}

	if err := queries.MarkNotificationDeliveryFailed(ctx, db.MarkNotificationDeliveryFailedParams{
		DeliveryID:   delivery.DeliveryID,
		ErrorMessage: errorMessage,
	}); err != nil {
		logger.Log.Error().Err(err).Str("key", key).Msg("failed to mark certificate expiry notification delivery failed")
		return deliveryFailed
	}

	if err := tx.Commit(ctx); err != nil {
		logger.Log.Error().Err(err).Str("key", key).Msg("failed to commit certificate expiry notification failure")
		return deliveryUnconfirmed
	}
	return deliveryFailed
}

func enqueueEmailNotification(parent context.Context, pool *pgxpool.Pool, riverClient *river.Client[pgx.Tx], cert db.GetExpiringCertificatesWithContextRow, recipientEmail, recipientName string, tier NotificationTier, expiryStr string) deliveryOutcome {
	if riverClient == nil {
		logger.Log.Error().
			Str("certificate_id", cert.CertificateID.String()).
			Str("certificate", cert.CertificateName).
			Str("tier", tier.Name).
			Msg("River client is not configured, skipping certificate expiry email")
		return deliveryFailed
	}

	ctx, cancel := context.WithTimeout(parent, 60*time.Second)
	defer cancel()

	key := buildIdempotencyKey(cert.CertificateID.String(), expiryStr, tier.Name, "EMAIL")
	tx, err := pool.Begin(ctx)
	if err != nil {
		logger.Log.Error().Err(err).Str("key", key).Msg("failed to begin certificate expiry email enqueue transaction")
		return deliveryFailed
	}
	defer tx.Rollback(ctx)

	subject, body := CertificateExpiryEmailMessage(recipientName, cert.AssetName, cert.ComponentName, cert.CertificateName, expiryStr, tier.Label, tier.EmailText)
	inserted, err := EnqueueNotificationEmailTx(ctx, tx, riverClient, NotificationDeliveryParams{
		SourceType:     NotificationSourceCertificateExpiry,
		SourceID:       cert.CertificateID,
		Channel:        NotificationChannelEmail,
		Tier:           tier.Name,
		IdempotencyKey: key,
		Tags:           []string{"certificate-expiry", "email"},
	}, NotificationEmailArgs{
		ToAddress: recipientEmail,
		Subject:   subject,
		Body:      body,
	})
	if !inserted && err == nil {
		logger.Log.Info().
			Str("certificate_id", cert.CertificateID.String()).
			Str("certificate", cert.CertificateName).
			Str("key", key).
			Str("channel", "EMAIL").
			Str("tier", tier.Name).
			Msg("notification slot already claimed, skipping email enqueue")
		return deliverySkipped
	}
	if err != nil {
		logger.Log.Error().
			Err(err).
			Str("certificate_id", cert.CertificateID.String()).
			Str("certificate", cert.CertificateName).
			Str("key", key).
			Str("channel", "EMAIL").
			Str("tier", tier.Name).
			Msg("failed to claim email notification slot")
		return deliveryFailed
	}

	if err := tx.Commit(ctx); err != nil {
		logger.Log.Error().
			Err(err).
			Str("certificate_id", cert.CertificateID.String()).
			Str("certificate", cert.CertificateName).
			Str("key", key).
			Msg("failed to commit certificate expiry email enqueue")
		return deliveryUnconfirmed
	}

	logger.Log.Info().
		Str("certificate_id", cert.CertificateID.String()).
		Str("certificate", cert.CertificateName).
		Str("key", key).
		Str("channel", "EMAIL").
		Str("tier", tier.Name).
		Msg("certificate expiry email enqueued")
	return deliveryQueued
}

func enqueueClickUpNotification(parent context.Context, pool *pgxpool.Pool, riverClient *river.Client[pgx.Tx], cert db.GetExpiringCertificatesWithContextRow, tier NotificationTier, expiryStr string) deliveryOutcome {
	if riverClient == nil {
		logger.Log.Error().
			Str("certificate_id", cert.CertificateID.String()).
			Str("certificate", cert.CertificateName).
			Str("tier", tier.Name).
			Msg("River client is not configured, skipping certificate expiry ClickUp task")
		return deliveryFailed
	}

	ctx, cancel := context.WithTimeout(parent, 60*time.Second)
	defer cancel()

	key := buildIdempotencyKey(cert.CertificateID.String(), expiryStr, tier.Name, "CLICKUP")
	tx, err := pool.Begin(ctx)
	if err != nil {
		logger.Log.Error().Err(err).Str("key", key).Msg("failed to begin certificate expiry ClickUp enqueue transaction")
		return deliveryFailed
	}
	defer tx.Rollback(ctx)

	clickUpPayload := CertificateExpiryClickUpPayload(cert.CertificateName, cert.AssetName, cert.ComponentName, *cert.ExpiryDate)
	inserted, err := EnqueueNotificationClickUpTx(ctx, tx, riverClient, NotificationDeliveryParams{
		SourceType:     NotificationSourceCertificateExpiry,
		SourceID:       cert.CertificateID,
		Channel:        NotificationChannelClickUp,
		Tier:           tier.Name,
		IdempotencyKey: key,
		Tags:           []string{"certificate-expiry", "clickup"},
	}, NotificationClickUpArgs{
		Name:        clickUpPayload.Name,
		Description: clickUpPayload.Description,
		Priority:    clickUpPayload.Priority,
		DueAt:       time.UnixMilli(clickUpPayload.DueDate),
	})
	if !inserted && err == nil {
		logger.Log.Info().
			Str("certificate_id", cert.CertificateID.String()).
			Str("certificate", cert.CertificateName).
			Str("key", key).
			Str("channel", "CLICKUP").
			Str("tier", tier.Name).
			Msg("notification slot already claimed, skipping ClickUp enqueue")
		return deliverySkipped
	}
	if err != nil {
		logger.Log.Error().
			Err(err).
			Str("certificate_id", cert.CertificateID.String()).
			Str("certificate", cert.CertificateName).
			Str("key", key).
			Str("channel", "CLICKUP").
			Str("tier", tier.Name).
			Msg("failed to claim ClickUp notification slot")
		return deliveryFailed
	}

	if err := tx.Commit(ctx); err != nil {
		logger.Log.Error().
			Err(err).
			Str("certificate_id", cert.CertificateID.String()).
			Str("certificate", cert.CertificateName).
			Str("key", key).
			Msg("failed to commit certificate expiry ClickUp enqueue")
		return deliveryUnconfirmed
	}

	logger.Log.Info().
		Str("certificate_id", cert.CertificateID.String()).
		Str("certificate", cert.CertificateName).
		Str("key", key).
		Str("channel", "CLICKUP").
		Str("tier", tier.Name).
		Msg("certificate expiry ClickUp task enqueued")
	return deliveryQueued
}

func RunExpiryCheck(parent context.Context, pool *pgxpool.Pool, riverClient *river.Client[pgx.Tx]) (ScanResult, error) {
	ctx, cancel := context.WithTimeout(parent, 60*time.Second)
	defer cancel()

	queries := db.New(pool)
	recipientEmail := os.Getenv("ALERT_RECIPIENT_EMAIL")
	recipientName := os.Getenv("ALERT_RECIPIENT_NAME")
	if recipientName == "" {
		recipientName = "Maintenance team"
	}

	daysThreshold := 30
	if daysThresholdStr := os.Getenv("EXPIRY_ALERT_DAYS"); daysThresholdStr != "" {
		if threshold, err := strconv.Atoi(daysThresholdStr); err == nil {
			daysThreshold = threshold
		}
	}

	now := DubaiTime(time.Now())
	thresholdDate := time.Date(now.Year(), now.Month(), now.Day()+daysThreshold+1, 0, 0, 0, 0, time.UTC).Add(-time.Microsecond)
	certificates, err := queries.GetExpiringCertificatesWithContext(ctx, &thresholdDate)
	if err != nil {
		logger.Log.Error().Err(err).Msg("failed to fetch expiring certificates")
		return ScanResult{Incomplete: true}, err
	}

	if len(certificates) == 0 {
		logger.Log.Info().Msg("no expiring certificates found")
		return ScanResult{}, nil
	}

	logger.Log.Info().
		Int("count", len(certificates)).
		Msg("found expiring certificates, processing notifications")

	var result ScanResult
	for _, cert := range certificates {
		if result.cancelled(ctx) {
			break
		}
		notifyExpiring(&result, ctx, pool, riverClient, cert, recipientEmail, recipientName, now)
	}

	result.cancelled(ctx)
	logger.Log.Info().Interface("result", result).Msg(result.Message("certificate expiry scheduler run completed"))
	return result, nil
}

func runExpiryCheck(pool *pgxpool.Pool, riverClient *river.Client[pgx.Tx]) {
	if _, err := RunExpiryCheck(context.Background(), pool, riverClient); err != nil {
		logger.Log.Error().Err(err).Msg("certificate expiry check failed")
	}
}

func buildIdempotencyKey(certID, expiryDate, tier, channel string) string {
	return fmt.Sprintf("cert-expiry:%s:%s:%s:%s", certID, expiryDate, tier, channel)
}

func DubaiTime(t time.Time) time.Time { return t.In(certificateNotificationLocation) }

// DubaiDocumentDate returns the calendar date used for document validity and reminders.
func DubaiDocumentDate(expiry time.Time) string {
	return expiry.In(certificateNotificationLocation).Format("2006-01-02")
}

func daysUntilCertificateExpiry(expiry time.Time, now time.Time) int {
	expiryLocal := expiry.In(certificateNotificationLocation)
	nowLocal := now.In(certificateNotificationLocation)
	expiryDate := time.Date(expiryLocal.Year(), expiryLocal.Month(), expiryLocal.Day(), 0, 0, 0, 0, certificateNotificationLocation)
	today := time.Date(nowLocal.Year(), nowLocal.Month(), nowLocal.Day(), 0, 0, 0, 0, certificateNotificationLocation)
	return int(expiryDate.Sub(today).Hours() / 24)
}

func notificationTierForDays(daysUntilExpiry int) (NotificationTier, bool) {
	if daysUntilExpiry < 0 {
		return notificationTiers[0], true
	}
	for _, tier := range notificationTiers[1:] {
		if daysUntilExpiry <= tier.MaxDays {
			return tier, true
		}
	}
	return NotificationTier{}, false
}

func clickUpConfigured() bool {
	return os.Getenv("CLICKUP_API_TOKEN") != "" && os.Getenv("CLICKUP_LIST_ID") != ""
}

func StartExpiryScheduler(pool *pgxpool.Pool, riverClient *river.Client[pgx.Tx]) {
	go runExpiryCheck(pool, riverClient)

	c := cron.New()

	schedule := os.Getenv("ALERT_CRON_SCHEDULE")
	if schedule == "" {
		schedule = "0 8 * * *"
	}

	_, err := c.AddFunc(schedule, func() {
		logger.Log.Info().Msg("running daily certificate expiry check")
		runExpiryCheck(pool, riverClient)
	})
	if err != nil {
		logger.Log.Error().Err(err).Msg("failed to register cron job")
		return
	}

	c.Start()
	logger.Log.Info().Str("schedule", schedule).Msg("certificate expiry scheduler started")
}
