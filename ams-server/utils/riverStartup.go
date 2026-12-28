package utils

import (
	"context"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/maisarasherif/asset-management-system/ams-server/logger"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"github.com/riverqueue/river/rivermigrate"
	"log/slog"
	"net/http"
	"os"
	"riverqueue.com/riverui"
)

func StartRiver(ctx context.Context, pool *pgxpool.Pool) (*river.Client[pgx.Tx], http.Handler, error) {
	driver := riverpgxv5.New(pool)
	migrator, err := rivermigrate.New(driver, nil)
	if err != nil {
		return nil, nil, err
	}
	if _, err := migrator.Migrate(ctx, rivermigrate.DirectionUp, nil); err != nil {
		return nil, nil, err
	}

	workers := river.NewWorkers()
	river.AddWorker(workers, &PasswordResetEmailWorker{pool: pool})
	river.AddWorker(workers, &NotificationEmailWorker{pool: pool})
	river.AddWorker(workers, &NotificationClickUpWorker{pool: pool})
	river.AddWorker(workers, &HRAdminDocumentPurgeWorker{pool: pool})

	client, err := river.NewClient(driver, &river.Config{
		Logger:      riverLogger(),
		MaxAttempts: 5,
		Queues: map[string]river.QueueConfig{
			PasswordResetQueue:        {MaxWorkers: 2},
			HRAdminDocumentPurgeQueue: {MaxWorkers: 2},
		},
		Workers: workers,
	})
	if err != nil {
		return nil, nil, err
	}
	if err := client.Start(ctx); err != nil {
		return nil, nil, err
	}

	uiHandler, err := riverui.NewHandler(&riverui.HandlerOpts{
		Endpoints:                riverui.NewEndpoints(client, nil),
		JobListHideArgsByDefault: true,
		Logger:                   riverLogger(),
		Prefix:                   "/v1/admin/jobs",
	})
	if err != nil {
		return nil, nil, err
	}
	go func() {
		if err := uiHandler.Start(ctx); err != nil && ctx.Err() == nil {
			logger.Log.Error().Err(err).Msg("River UI handler stopped")
		}
	}()

	return client, uiHandler, nil
}

func riverLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
}

func StopRiver(ctx context.Context, client *river.Client[pgx.Tx]) error {
	if client == nil {
		return nil
	}
	return client.Stop(ctx)
}
