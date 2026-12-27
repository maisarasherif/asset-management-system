package maintenance

import (
	"bytes"
	"context"
	"math"
	"slices"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	db "github.com/maisarasherif/asset-management-system/ams-server/db/generated"
	"github.com/maisarasherif/asset-management-system/ams-server/dto"
)

func (s Service) SetStockCount(ctx context.Context, actor, store, part uuid.UUID, input dto.StockCountInput) (db.MaintenanceStock, error) {
	if input.StoreID == uuid.Nil || input.PartID == uuid.Nil {
		return db.MaintenanceStock{}, InputError("Reopen the count form to load the store and part")
	}
	if input.StoreID != store || input.PartID != part {
		return db.MaintenanceStock{}, Conflict("The store or part changed. Reopen the count form and try again")
	}
	reason := strings.TrimSpace(input.Reason)
	if input.Quantity == nil || *input.Quantity < 0 || input.Version == nil || *input.Version < 0 || reason == "" {
		return db.MaintenanceStock{}, InputError("Enter a nonnegative whole count, the current version, and a reason")
	}
	return inTransaction(ctx, s.Pool, func(_ pgx.Tx, q *db.Queries) (db.MaintenanceStock, error) {
		if err := q.EnsureMaintenanceStock(ctx, db.EnsureMaintenanceStockParams{StoreID: store, PartID: part}); err != nil {
			return db.MaintenanceStock{}, err
		}
		stock, err := q.LockMaintenanceStock(ctx, db.LockMaintenanceStockParams{StoreID: store, PartID: part})
		if err != nil {
			return stock, err
		}
		if stock.Version != *input.Version {
			return stock, Conflict("Stock changed since you opened this form. Reopen the count and try again")
		}
		return changeStock(ctx, q, stock, *input.Quantity, db.CreateMaintenanceStockChangeParams{
			ChangeID: uuid.New(), Reason: reason, ChangedBy: &actor,
		})
	})
}

func changeStock(ctx context.Context, q *db.Queries, stock db.MaintenanceStock, quantity int64, log db.CreateMaintenanceStockChangeParams) (db.MaintenanceStock, error) {
	saved, err := q.SaveMaintenanceStock(ctx, db.SaveMaintenanceStockParams{StoreID: stock.StoreID, PartID: stock.PartID, Quantity: quantity})
	if err != nil {
		return saved, err
	}
	log.StoreID, log.PartID = stock.StoreID, stock.PartID
	log.PreviousQuantity, log.Quantity = stock.Quantity, saved.Quantity
	return saved, q.CreateMaintenanceStockChange(ctx, log)
}

func (s Service) RecordUsage(ctx context.Context, actor, orderID uuid.UUID, input dto.PartUsageInput) (db.MaintenancePartUsage, error) {
	if input.RequestID == uuid.Nil || input.StoreID == uuid.Nil || input.PartID == uuid.Nil || input.Quantity <= 0 {
		return db.MaintenancePartUsage{}, InputError("Select a store and part, and enter a positive whole quantity")
	}
	return inTransaction(ctx, s.Pool, func(_ pgx.Tx, q *db.Queries) (db.MaintenancePartUsage, error) {
		order, err := q.LockMaintenanceWorkOrder(ctx, orderID)
		if err != nil {
			return db.MaintenancePartUsage{}, err
		}
		usage, err := q.GetMaintenanceUsage(ctx, input.RequestID)
		if err == nil {
			change, err := q.GetMaintenanceStockChange(ctx, input.RequestID)
			if err != nil {
				return usage, err
			}
			if usage.WorkOrderID != orderID || usage.StoreID != input.StoreID || usage.PartID != input.PartID ||
				change.ChangedBy == nil || *change.ChangedBy != actor || change.ResultingUsage == nil || *change.ResultingUsage != input.Quantity {
				return usage, Conflict("This request ID already belongs to another usage entry")
			}
			return usage, nil
		}
		if !missing(err) {
			return usage, err
		}
		if !isOpen(order) {
			return usage, Conflict("This work order is closed")
		}
		stock, err := q.LockMaintenanceStock(ctx, db.LockMaintenanceStockParams{StoreID: input.StoreID, PartID: input.PartID})
		if missing(err) || err == nil && input.Quantity > stock.Quantity {
			return usage, Conflict("Insufficient stock at the selected store")
		}
		if err != nil {
			return usage, err
		}
		usage, err = q.CreateMaintenanceUsage(ctx, db.CreateMaintenanceUsageParams{
			UsageID: input.RequestID, WorkOrderID: orderID, StoreID: input.StoreID,
			PartID: input.PartID, Quantity: input.Quantity, RecordedBy: &actor,
		})
		if err != nil {
			return usage, err
		}
		_, err = changeStock(ctx, q, stock, stock.Quantity-input.Quantity, db.CreateMaintenanceStockChangeParams{
			ChangeID: input.RequestID, UsageID: &usage.UsageID, ResultingUsage: &input.Quantity, Reason: "Work order usage", ChangedBy: &actor,
		})
		return usage, err
	})
}

func (s Service) CorrectUsage(ctx context.Context, actor, id uuid.UUID, input dto.PartUsageCorrection) (db.MaintenancePartUsage, error) {
	reason := strings.TrimSpace(input.Reason)
	if input.RequestID == uuid.Nil || input.RequestID == id || input.Quantity == nil || *input.Quantity < 0 || input.Version < 1 || reason == "" {
		return db.MaintenancePartUsage{}, InputError("Enter a whole quantity and explain the correction")
	}
	return inTransaction(ctx, s.Pool, func(_ pgx.Tx, q *db.Queries) (db.MaintenancePartUsage, error) {
		usage, err := q.GetMaintenanceUsage(ctx, id)
		if err != nil {
			return usage, err
		}
		order, err := q.LockMaintenanceWorkOrder(ctx, usage.WorkOrderID)
		if err != nil {
			return usage, err
		}
		usage, err = q.GetMaintenanceUsage(ctx, id)
		if err != nil {
			return usage, err
		}
		change, err := q.GetMaintenanceStockChange(ctx, input.RequestID)
		if err == nil {
			if change.UsageID == nil || *change.UsageID != id || change.ChangedBy == nil || *change.ChangedBy != actor ||
				change.ResultingUsage == nil || *change.ResultingUsage != *input.Quantity || change.Reason != reason {
				return usage, Conflict("This request ID already belongs to another change")
			}
			return usage, nil
		}
		if !missing(err) {
			return usage, err
		}
		if !isOpen(order) {
			return usage, Conflict("This work order is closed")
		}
		if usage.Version != input.Version {
			return usage, Conflict("Usage changed since you opened this form. Refresh and try again")
		}
		stock, err := q.LockMaintenanceStock(ctx, db.LockMaintenanceStockParams{StoreID: usage.StoreID, PartID: usage.PartID})
		if err != nil {
			return usage, err
		}
		delta := *input.Quantity - usage.Quantity
		if delta > stock.Quantity {
			return usage, Conflict("Insufficient stock at the original store")
		}
		if delta < 0 && stock.Quantity > math.MaxInt64+delta {
			return usage, Conflict("Correcting this entry would exceed the maximum stock balance")
		}
		usage, err = q.SaveMaintenanceUsage(ctx, db.SaveMaintenanceUsageParams{UsageID: id, Quantity: *input.Quantity})
		if err != nil {
			return usage, err
		}
		_, err = changeStock(ctx, q, stock, stock.Quantity-delta, db.CreateMaintenanceStockChangeParams{
			ChangeID: input.RequestID, UsageID: &id, ResultingUsage: input.Quantity, Reason: reason, ChangedBy: &actor,
		})
		return usage, err
	})
}

// The caller holds the work order lock until cancellation and all credits commit.
func returnParts(ctx context.Context, q *db.Queries, actor, order uuid.UUID, returns []dto.PartReturn) error {
	type partReturn struct {
		usage    db.MaintenancePartUsage
		quantity int64
	}
	seen := make(map[uuid.UUID]bool, len(returns))
	credits := make([]partReturn, 0, len(returns))
	var stockKeys []db.LockMaintenanceStockParams
	stocks := make(map[db.LockMaintenanceStockParams]db.MaintenanceStock)
	for _, r := range returns {
		if seen[r.UsageID] || r.Quantity < 0 {
			return InputError("Provide one nonnegative return per usage entry")
		}
		seen[r.UsageID] = true
		u, err := q.GetMaintenanceUsage(ctx, r.UsageID)
		if missing(err) || err == nil && u.WorkOrderID != order {
			return InputError("Select usage from this work order")
		}
		if err != nil {
			return err
		}
		if u.Version != r.Version {
			return Conflict("Usage changed. Reopen the cancellation and try again")
		}
		if r.Quantity > u.Quantity {
			return InputError("Returned quantity exceeds recorded usage")
		}
		if r.Quantity == 0 {
			continue
		}
		credits = append(credits, partReturn{usage: u, quantity: r.Quantity})
		key := db.LockMaintenanceStockParams{StoreID: u.StoreID, PartID: u.PartID}
		if _, exists := stocks[key]; !exists {
			stockKeys = append(stockKeys, key)
			stocks[key] = db.MaintenanceStock{}
		}
	}

	// Orders on different assets can share balances. Lock each balance once in the same order.
	slices.SortFunc(stockKeys, func(a, b db.LockMaintenanceStockParams) int {
		if cmp := bytes.Compare(a.StoreID[:], b.StoreID[:]); cmp != 0 {
			return cmp
		}
		return bytes.Compare(a.PartID[:], b.PartID[:])
	})
	for _, key := range stockKeys {
		stock, err := q.LockMaintenanceStock(ctx, key)
		if err != nil {
			return err
		}
		stocks[key] = stock
	}

	for _, credit := range credits {
		key := db.LockMaintenanceStockParams{StoreID: credit.usage.StoreID, PartID: credit.usage.PartID}
		stock := stocks[key]
		if credit.quantity > math.MaxInt64-stock.Quantity {
			return Conflict("Return exceeds the stock balance limit")
		}
		usage, err := q.SaveMaintenanceUsage(ctx, db.SaveMaintenanceUsageParams{
			UsageID: credit.usage.UsageID, Quantity: credit.usage.Quantity - credit.quantity,
		})
		if err != nil {
			return err
		}
		saved, err := changeStock(ctx, q, stock, stock.Quantity+credit.quantity, db.CreateMaintenanceStockChangeParams{
			ChangeID: uuid.New(), UsageID: &usage.UsageID, ResultingUsage: &usage.Quantity,
			Reason: "Work order cancellation return", ChangedBy: &actor,
		})
		if err != nil {
			return err
		}
		stocks[key] = saved
	}
	return nil
}
