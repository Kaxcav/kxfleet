package notifications

// Consumidor "notifications" (Parte 8.4): reage a eventos de domínio e
// ENFILEIRA notificações na mesma tx do evento (outbox). Nenhuma entrega
// acontece aqui — o drenador (queue.go) entrega fora de tx.
//
// Matriz (Parte 5 + decisões #24/#30):
//   - alert.triggered severity critical → roles [manager, tenant_admin],
//     canais = channels da regra ∩ [push, inapp, email]
//   - alert.triggered demais severidades → roles [manager],
//     canais = channels da regra ∩ [push, inapp]
//   - vehicle.blocked → roles [manager], canais [push, inapp]
//   - work_order.created → roles [manager], canais [inapp]
// StartFromLatest: true — o primeiro boot não notifica o histórico.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	dbgen "kxfleet/api/internal/gen/db"
)

// Name/StartFromLatest satisfazem a interface metrics.Consumer
// (estrutural — este pacote não importa metrics).
func (s *Service) Name() string          { return "notifications" }
func (s *Service) StartFromLatest() bool { return true }

// Apply enfileira as notificações do evento na tx do consumidor.
func (s *Service) Apply(ctx context.Context, _ pgx.Tx, q *dbgen.Queries, ev dbgen.Event) error {
	switch ev.Type {
	case "alert.triggered":
		return s.onAlertTriggered(ctx, q, ev)
	case "vehicle.blocked":
		return s.onVehicleBlocked(ctx, q, ev)
	case "work_order.created":
		return s.onWorkOrderCreated(ctx, q, ev)
	default:
		return nil
	}
}

// --- alert.triggered -------------------------------------------------------

func (s *Service) onAlertTriggered(ctx context.Context, q *dbgen.Queries, ev dbgen.Event) error {
	var p struct {
		Alert struct {
			ID          string  `json:"id"`
			Severity    string  `json:"severity"`
			SubjectType string  `json:"subject_type"`
			SubjectID   string  `json:"subject_id"`
			RuleID      *string `json:"rule_id"`
			RuleName    string  `json:"rule_name"`
			UnitID      *string `json:"unit_id"`
		} `json:"alert"`
	}
	if err := json.Unmarshal(ev.Payload, &p); err != nil {
		return fmt.Errorf("notifications: payload alert.triggered: %w", err)
	}
	alertID, err := uuid.Parse(p.Alert.ID)
	if err != nil {
		return fmt.Errorf("notifications: alert_id inválido: %w", err)
	}
	var unitID *uuid.UUID
	if p.Alert.UnitID != nil {
		if id, err := uuid.Parse(*p.Alert.UnitID); err == nil {
			unitID = &id
		}
	}

	// Canais da regra (default inapp+push quando a regra sumiu — FK set null).
	channels := []string{"inapp", "push"}
	if p.Alert.RuleID != nil {
		if ruleID, err := uuid.Parse(*p.Alert.RuleID); err == nil {
			if rule, err := q.GetAlertRule(ctx, ruleID); err == nil && len(rule.Channels) > 0 {
				channels = rule.Channels
			} else if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return fmt.Errorf("notifications: regra do alerta: %w", err)
			}
		}
	}

	roles := []string{"manager"}
	allowed := map[string]bool{"inapp": true, "push": true}
	if p.Alert.Severity == "critical" {
		roles = []string{"manager", "tenant_admin"}
		allowed["email"] = true
	}

	data := map[string]any{
		"kind": "alert", "alert_id": alertID.String(),
		"title": p.Alert.RuleName, "severity": p.Alert.Severity,
	}
	if p.Alert.SubjectType != "" && p.Alert.SubjectID != "" {
		data["subject_type"] = p.Alert.SubjectType
		data["subject_id"] = p.Alert.SubjectID
	}
	payload, err := json.Marshal(data)
	if err != nil {
		return fmt.Errorf("notifications: payload alerta: %w", err)
	}
	return s.enqueueFor(ctx, q, ev.TenantID, roles, intersect(channels, allowed), unitID, payload, &alertID)
}

// --- vehicle.blocked --------------------------------------------------------

func (s *Service) onVehicleBlocked(ctx context.Context, q *dbgen.Queries, ev dbgen.Event) error {
	var p struct {
		VehicleID string  `json:"vehicle_id"`
		UnitID    *string `json:"unit_id"`
		Reason    string  `json:"reason"`
	}
	if err := json.Unmarshal(ev.Payload, &p); err != nil {
		return fmt.Errorf("notifications: payload vehicle.blocked: %w", err)
	}
	var unitID *uuid.UUID
	if p.UnitID != nil {
		if id, err := uuid.Parse(*p.UnitID); err == nil {
			unitID = &id
		}
	}
	plate := p.VehicleID
	if vid, err := uuid.Parse(p.VehicleID); err == nil {
		if v, err := q.GetVehicle(ctx, vid); err == nil {
			plate = v.Plate
		}
	}
	payload, err := json.Marshal(map[string]any{
		"kind": "vehicle_blocked", "vehicle_id": p.VehicleID,
		"title": "Veículo bloqueado: " + plate, "reason": p.Reason,
	})
	if err != nil {
		return fmt.Errorf("notifications: payload bloqueio: %w", err)
	}
	return s.enqueueFor(ctx, q, ev.TenantID, []string{"manager"}, []string{"push", "inapp"},
		unitID, payload, nil)
}

// --- work_order.created -----------------------------------------------------

func (s *Service) onWorkOrderCreated(ctx context.Context, q *dbgen.Queries, ev dbgen.Event) error {
	var p struct {
		WorkOrderID string `json:"work_order_id"`
		VehicleID   string `json:"vehicle_id"`
	}
	if err := json.Unmarshal(ev.Payload, &p); err != nil {
		return fmt.Errorf("notifications: payload work_order.created: %w", err)
	}
	var unitID *uuid.UUID
	if woID, err := uuid.Parse(p.WorkOrderID); err == nil {
		if wo, err := q.GetWorkOrder(ctx, woID); err == nil && wo.UnitID != nil {
			unitID = wo.UnitID
		}
	}
	payload, err := json.Marshal(map[string]any{
		"kind": "work_order", "work_order_id": p.WorkOrderID, "vehicle_id": p.VehicleID,
		"title": "Nova ordem de serviço",
	})
	if err != nil {
		return fmt.Errorf("notifications: payload OS: %w", err)
	}
	return s.enqueueFor(ctx, q, ev.TenantID, []string{"manager"}, []string{"inapp"},
		unitID, payload, nil)
}

// --- enfileiramento ---------------------------------------------------------

// enqueueFor resolve os destinatários (papel + escopo da unidade do fato) e
// enfileira 1 linha por destinatário × canal, na tx do evento.
func (s *Service) enqueueFor(ctx context.Context, q *dbgen.Queries, tenantID uuid.UUID,
	roles, channels []string, unitID *uuid.UUID, payload []byte, alertID *uuid.UUID) error {
	if len(channels) == 0 {
		return nil
	}
	recipients, err := q.ListNotificationRecipients(ctx, dbgen.ListNotificationRecipientsParams{
		TenantID: &tenantID, Roles: roles, UnitID: unitID,
	})
	if err != nil {
		return fmt.Errorf("notifications: destinatários: %w", err)
	}
	for _, r := range recipients {
		for _, ch := range channels {
			recipientID := r.ID
			if _, err := q.EnqueueNotification(ctx, dbgen.EnqueueNotificationParams{
				TenantID: tenantID, UserID: &recipientID, Channel: ch, AlertID: alertID, Payload: payload,
			}); err != nil {
				return fmt.Errorf("notifications: enfileirar %s: %w", ch, err)
			}
		}
	}
	if len(recipients) > 0 {
		slog.DebugContext(ctx, "notifications enfileiradas",
			"tenant", tenantID, "recipients", len(recipients), "channels", channels)
	}
	return nil
}

func intersect(channels []string, allowed map[string]bool) []string {
	out := make([]string, 0, len(channels))
	for _, c := range channels {
		if allowed[c] {
			out = append(out, c)
		}
	}
	return out
}
