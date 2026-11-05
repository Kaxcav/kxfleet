package demo

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/events"
)

// settleRealPathCriticals fecha as NCs críticas sintéticas, exceto as três
// forçadas de hoje, e desbloqueia pelo mesmo par update transacional + evento
// usado pelos serviços de domínio. A taxa de checklists críticos não muda.
func (s *Service) settleRealPathCriticals(ctx context.Context, t *seedTenant, since time.Time, keepChecklistIDs []uuid.UUID) error {
	var rows []dbgen.Nonconformity
	if err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		var err error
		rows, err = dbgen.New(tx).ListDemoUnsettledCriticalNCs(ctx, dbgen.ListDemoUnsettledCriticalNCsParams{
			TenantID: t.id, Since: pgtype.Timestamptz{Time: since, Valid: true}, KeepChecklistIds: keepChecklistIDs,
		})
		return err
	}); err != nil {
		return fmt.Errorf("demo: listar críticos históricos para liquidação: %w", err)
	}

	actor := t.managers[0]
	for _, nc := range rows {
		if err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
			q := dbgen.New(tx)
			updated, err := q.UpdateNonconformityStatus(ctx, dbgen.UpdateNonconformityStatusParams{
				ID: nc.ID, Status: "resolved", ResolvedBy: &actor,
				Note: pgtype.Text{String: "NC sintética resolvida após o histórico da demo", Valid: true},
			})
			if err != nil {
				return fmt.Errorf("resolver NC %s: %w", nc.ID, err)
			}
			if err := events.Emit(ctx, tx, events.Event{
				TenantID: t.id, Type: "nonconformity.resolved",
				AggregateType: "nonconformity", AggregateID: updated.ID,
				Payload: map[string]any{
					"vehicle_id": updated.VehicleID.String(), "unit_id": updated.UnitID,
					"nc_category_id": updated.NcCategoryID, "severity": updated.Severity,
					"by": actor.String(),
				},
				ActorUserID: &actor,
			}); err != nil {
				return err
			}

			open, err := q.CountDemoOpenCriticalNCs(ctx, dbgen.CountDemoOpenCriticalNCsParams{
				TenantID: t.id, VehicleID: updated.VehicleID,
			})
			if err != nil {
				return err
			}
			if open == 0 {
				vehicle, err := q.GetVehicle(ctx, updated.VehicleID)
				if err != nil {
					return err
				}
				if vehicle.Status == "blocked" {
					vehicle, err = q.SetVehicleStatus(ctx, dbgen.SetVehicleStatusParams{ID: vehicle.ID, Status: "active"})
					if err != nil {
						return err
					}
					if err := events.Emit(ctx, tx, events.Event{
						TenantID: t.id, Type: "vehicle.unblocked",
						AggregateType: "vehicle", AggregateID: vehicle.ID,
						Payload: map[string]any{
							"vehicle_id": vehicle.ID.String(), "unit_id": vehicle.UnitID,
							"reason": "NC crítica sintética resolvida", "by": actor.String(),
						},
						ActorUserID: &actor,
					}); err != nil {
						return err
					}
				}
			}

			diff, _ := json.Marshal(map[string]any{"nc_id": updated.ID, "vehicle_id": updated.VehicleID})
			return q.InsertDemoAudit(ctx, dbgen.InsertDemoAuditParams{
				TenantID: &t.id, ActorUserID: &actor, Action: "demo.seed_critical_resolve",
				TargetType: "nonconformity", TargetID: &updated.ID, Diff: diff,
			})
		}); err != nil {
			return fmt.Errorf("demo: liquidar crítico histórico: %w", err)
		}
	}
	return nil
}
