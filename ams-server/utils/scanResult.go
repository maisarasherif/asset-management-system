package utils

import "context"

type ScanResult struct {
	Eligible    int  `json:"eligible"`
	Queued      int  `json:"queued"`
	Skipped     int  `json:"skipped"`
	Failed      int  `json:"failed"`
	Unconfirmed int  `json:"unconfirmed"`
	Incomplete  bool `json:"incomplete"`
}

type deliveryOutcome int

const (
	deliveryFailed deliveryOutcome = iota
	deliveryQueued
	deliverySkipped
	deliveryUnconfirmed
)

func (s *ScanResult) add(outcome deliveryOutcome) {
	switch outcome {
	case deliveryQueued:
		s.Queued++
	case deliverySkipped:
		s.Skipped++
	case deliveryUnconfirmed:
		s.Unconfirmed++
		s.Incomplete = true
	default:
		s.Failed++
	}
}

func (s ScanResult) Message(success string) string {
	if s.Incomplete {
		return "Scan incomplete"
	}
	if s.Failed > 0 {
		return "Completed with errors"
	}
	return success
}

func (s *ScanResult) cancelled(ctx context.Context) bool {
	if ctx.Err() != nil {
		s.Incomplete = true
		return true
	}
	return false
}
