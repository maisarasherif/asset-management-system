package controllers

import (
	"testing"
	"time"
)

func TestComputeCertificateStatusAtUsesCalendarDates(t *testing.T) {
	today := time.Date(2026, time.May, 13, 15, 30, 0, 0, time.UTC)

	cases := []struct {
		name       string
		expiryDate time.Time
		expected   string
	}{
		{
			name:       "past calendar date is expired",
			expiryDate: time.Date(2026, time.April, 30, 0, 0, 0, 0, time.UTC),
			expected:   "EXPIRED",
		},
		{
			name:       "same calendar date is expiring soon",
			expiryDate: time.Date(2026, time.May, 13, 0, 0, 0, 0, time.UTC),
			expected:   "EXPIRING_SOON",
		},
		{
			name:       "within thirty calendar days is expiring soon",
			expiryDate: time.Date(2026, time.June, 12, 0, 0, 0, 0, time.UTC),
			expected:   "EXPIRING_SOON",
		},
		{
			name:       "after thirty calendar days is valid",
			expiryDate: time.Date(2026, time.June, 13, 0, 0, 0, 0, time.UTC),
			expected:   "VALID",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if actual := computeCertificateStatusAt(tc.expiryDate, today); actual != tc.expected {
				t.Fatalf("expected %s, got %s", tc.expected, actual)
			}
		})
	}
}

func TestCertificateDubaiMidnight(t *testing.T) {
	expiry := time.Date(2027, 1, 31, 0, 0, 0, 0, time.UTC)
	for _, offset := range []int{0, 31} {
		now := expiry.AddDate(0, 0, -offset).Add(20 * time.Hour)
		before, after := "EXPIRING_SOON", "EXPIRED"
		if offset == 31 {
			before, after = "VALID", "EXPIRING_SOON"
		}
		if computeCertificateStatusAt(expiry, now.Add(-time.Second)) != before || computeCertificateStatusAt(expiry, now) != after {
			t.Fatalf("wrong status across %v", now)
		}
	}
}

func TestCertificateExpiryDayIgnoresViewerOffset(t *testing.T) {
	printedDay := time.Date(2026, time.June, 15, 0, 0, 0, 0, time.UTC)
	boundary := time.Date(2026, time.June, 15, 20, 0, 0, 0, time.UTC)
	for _, offset := range []int{-7, 0, 4} {
		zone := time.FixedZone("viewer", offset*60*60)
		expiry := printedDay.In(zone)
		if status := computeCertificateStatusAt(expiry, boundary.Add(-time.Second).In(zone)); status != "EXPIRING_SOON" {
			t.Fatalf("offset %d: expected validity through the Dubai expiry day, got %s", offset, status)
		}
		if status := computeCertificateStatusAt(expiry, boundary.In(zone)); status != "EXPIRED" {
			t.Fatalf("offset %d: expected expiry at the start of the next Dubai day, got %s", offset, status)
		}
	}
}
