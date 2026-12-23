package utils

import (
	"context"
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
)

func TestNotificationJobContracts(t *testing.T) {
	if (NotificationEmailArgs{}).Kind() != "notification_email" {
		t.Fatalf("expected generic email River kind, got %q", (NotificationEmailArgs{}).Kind())
	}
	if (NotificationClickUpArgs{}).Kind() != "notification_clickup" {
		t.Fatalf("expected generic ClickUp River kind, got %q", (NotificationClickUpArgs{}).Kind())
	}
}

func TestQueuedHRAdminEmailUsesCurrentRecipients(t *testing.T) {
	args := NotificationEmailArgs{
		SourceType: NotificationSourceHRAdminCompliance,
		ToAddress:  "kept@example.com, removed@example.com",
	}
	for _, tc := range []struct {
		name    string
		current string
		missing bool
		want    []string
		invalid bool
	}{
		{name: "recipient removed", current: "kept@example.com, added@example.com", want: []string{"kept@example.com", "added@example.com"}},
		{name: "list cleared", current: " "},
		{name: "no configuration", missing: true},
		{name: "invalid destination", current: "invalid address", invalid: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := notificationEmailRecipients(context.Background(), args, func(_ context.Context, product string) (db.GetProductNotificationConfigurationRow, error) {
				if product != "HR_ADMIN" {
					t.Fatalf("expected HR/Admin settings, got %q", product)
				}
				if tc.missing {
					return db.GetProductNotificationConfigurationRow{}, pgx.ErrNoRows
				}
				return db.GetProductNotificationConfigurationRow{EmailRecipients: tc.current}, nil
			})
			if !slices.Equal(got, tc.want) || (err != nil) != tc.invalid {
				t.Fatalf("recipients = %v, err = %v; want %v, invalid = %v", got, err, tc.want, tc.invalid)
			}
		})
	}
	ams := NotificationEmailArgs{SourceType: NotificationSourceCertificateExpiry, ToAddress: "ams@example.com"}
	got, err := notificationEmailRecipients(context.Background(), ams, nil)
	if err != nil || !slices.Equal(got, []string{ams.ToAddress}) {
		t.Fatalf("AMS recipients = %v, err = %v", got, err)
	}
}

func TestValidateNotificationDeliveryRejectsWrongChannel(t *testing.T) {
	params := NotificationDeliveryParams{
		SourceType:     NotificationSourceRoutineMaintenance,
		SourceID:       uuid.New(),
		Channel:        NotificationChannelClickUp,
		IdempotencyKey: "routine-maintenance:test:CLICKUP",
	}
	if err := validateNotificationDelivery(params, NotificationChannelEmail); err == nil {
		t.Fatal("expected wrong channel to be rejected")
	}
}
