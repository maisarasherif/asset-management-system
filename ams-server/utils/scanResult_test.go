package utils

import (
	"context"
	"testing"
)

func TestScanResultCountsCommittedWork(t *testing.T) {
	var s ScanResult
	s.add(deliveryQueued)
	s.add(deliverySkipped)
	s.add(deliveryFailed)
	if s.Queued != 1 || s.Skipped != 1 || s.Failed != 1 || s.Message("done") != "Completed with errors" {
		t.Fatal(s)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if !s.cancelled(ctx) || s.Message("done") != "Scan incomplete" {
		t.Fatal(s)
	}
	s.add(deliveryUnconfirmed)
	if s.Unconfirmed != 1 || s.Queued != 1 {
		t.Fatal(s)
	}
}
