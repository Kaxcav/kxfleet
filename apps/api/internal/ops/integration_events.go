package ops

// integration_events.go — quais eventos podem ser enviados e o que vai no corpo de cada um.
// Só entra aqui evento que o sistema emite de verdade hoje (events.Emit). O corpo é montado com
// LISTA DE CAMPOS PERMITIDOS: nada do payload interno passa sem estar listado (por isso
// "by"/"inspector_user_id", que identificam usuários, nunca saem), e todo dado extra lido do banco
// é filtrado pela empresa do evento.

import (
	"context"
	"encoding/json"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	dbgen "kxfleet/api/internal/gen/db"
)

// IntegrationEventDef descreve um evento oferecido na tela.
type IntegrationEventDef struct {
	Key    string   `json:"key"`
	Label  string   `json:"label"`
	Source string   `json:"source"` // de onde o sistema emite (documentação/relatório)
	Fields []string `json:"fields"` // campos de "data" no corpo enviado
}

// integrationEvents é o catálogo, na ordem em que aparece na tela.
var integrationEvents = []IntegrationEventDef{
	{Key: "work_order.created", Label: "Abertura de O.S", Source: "ops/maintenance.go (CreateServiceOrder), checklist/ingest.go e nc.go (O.S. automática), ops/orquestrador.go (robô)",
		Fields: []string{"work_order_id", "code", "title", "kind", "category", "step", "origin", "vehicle_id", "vehicle_plate"}},
	{Key: "work_order.done", Label: "Fechamento de O.S", Source: "ops/maintenance.go (mudança de etapa para concluída)",
		Fields: []string{"work_order_id", "code", "title", "kind", "category", "step", "vehicle_id", "vehicle_plate"}},
	{Key: "checklist.submitted", Label: "Checklist recebido", Source: "checklist/ingest.go (recebimento do aplicativo)",
		Fields: []string{"checklist_id", "unit_id", "vehicle_ids", "vehicle_plates", "result", "completed_at", "item_count", "nok_count"}},
	{Key: "nonconformity.opened", Label: "Não conformidade aberta", Source: "checklist/ingest.go (item reprovado no checklist)",
		Fields: []string{"nonconformity_id", "checklist_id", "vehicle_id", "vehicle_plate", "unit_id", "item_code", "nc_category_id", "severity"}},
	{Key: "nonconformity.resolved", Label: "Não conformidade resolvida", Source: "checklist/nc.go (atualização da não conformidade)",
		Fields: []string{"nonconformity_id", "vehicle_id", "vehicle_plate", "unit_id", "nc_category_id", "severity"}},
	{Key: "nonconformity.dismissed", Label: "Não conformidade descartada", Source: "checklist/nc.go (atualização da não conformidade)",
		Fields: []string{"nonconformity_id", "vehicle_id", "vehicle_plate", "unit_id", "nc_category_id", "severity"}},
	{Key: "vehicle.blocked", Label: "Veículo bloqueado", Source: "catalog/vehicles.go (bloqueio manual) e checklist/ingest.go (bloqueio automático)",
		Fields: []string{"vehicle_id", "vehicle_plate", "unit_id", "reason"}},
	{Key: "vehicle.unblocked", Label: "Veículo liberado", Source: "catalog/vehicles.go (liberação)",
		Fields: []string{"vehicle_id", "vehicle_plate", "unit_id"}},
}

func integrationEventKnown(key string) bool {
	for _, e := range integrationEvents {
		if e.Key == key {
			return true
		}
	}
	return false
}

func integrationEventDef(key string) (IntegrationEventDef, bool) {
	for _, e := range integrationEvents {
		if e.Key == key {
			return e, true
		}
	}
	return IntegrationEventDef{}, false
}

// pick copia só as chaves permitidas cujo valor é texto, número, booleano ou lista de textos.
func pick(src map[string]any, keys ...string) map[string]any {
	out := map[string]any{}
	for _, k := range keys {
		switch v := src[k].(type) {
		case string:
			if v != "" {
				out[k] = v
			}
		case float64, bool:
			out[k] = v
		case []any:
			list := make([]string, 0, len(v))
			for _, it := range v {
				if s, ok := it.(string); ok {
					list = append(list, s)
				}
			}
			out[k] = list
		}
	}
	return out
}

// buildIntegrationData monta o "data" do corpo para um evento do outbox (lido na transação do consumidor).
func buildIntegrationData(ctx context.Context, tx pgx.Tx, ev dbgen.Event) (map[string]any, error) {
	var raw map[string]any
	if len(ev.Payload) > 0 {
		if err := json.Unmarshal(ev.Payload, &raw); err != nil {
			return nil, err
		}
	}
	if raw == nil {
		raw = map[string]any{}
	}
	agg := ev.AggregateID.String()
	var data map[string]any
	switch ev.Type {
	case "work_order.created", "work_order.done":
		data = pick(raw, "origin", "vehicle_id")
		data["work_order_id"] = agg
		var code, title, kind, category, step, plate, vehicleID string
		err := tx.QueryRow(ctx, `
			select o.code, o.title, o.kind, o.category, o.step, coalesce(v.plate, ''), o.vehicle_id::text
			  from service_orders o left join vehicles v on v.id = o.vehicle_id and v.tenant_id = o.tenant_id
			 where o.id = $1 and o.tenant_id = $2`, ev.AggregateID, ev.TenantID).
			Scan(&code, &title, &kind, &category, &step, &plate, &vehicleID)
		if err != nil && err != pgx.ErrNoRows {
			return nil, err
		}
		if err == nil {
			data["code"], data["title"], data["kind"], data["category"], data["step"] = code, title, kind, category, step
			data["vehicle_id"] = vehicleID
			if plate != "" {
				data["vehicle_plate"] = plate
			}
		}
	case "checklist.submitted":
		data = pick(raw, "unit_id", "vehicle_ids", "result", "completed_at", "item_count", "nok_count")
		data["checklist_id"] = agg
		if ids, ok := data["vehicle_ids"].([]string); ok && len(ids) > 0 {
			if plates, err := plateList(ctx, tx, ev.TenantID, ids); err == nil && len(plates) > 0 {
				data["vehicle_plates"] = plates
			}
		}
	case "nonconformity.opened", "nonconformity.resolved", "nonconformity.dismissed":
		data = pick(raw, "checklist_id", "vehicle_id", "unit_id", "item_code", "nc_category_id", "severity")
		data["nonconformity_id"] = agg
		addPlate(ctx, tx, ev.TenantID, data)
	case "vehicle.blocked", "vehicle.unblocked":
		data = pick(raw, "vehicle_id", "unit_id", "reason")
		if _, ok := data["vehicle_id"]; !ok {
			data["vehicle_id"] = agg
		}
		addPlate(ctx, tx, ev.TenantID, data)
	default:
		return nil, nil
	}
	return data, nil
}

func addPlate(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, data map[string]any) {
	vid, _ := data["vehicle_id"].(string)
	if plates, err := plateList(ctx, tx, tenantID, []string{vid}); err == nil && len(plates) == 1 {
		data["vehicle_plate"] = plates[0]
	}
}

func plateList(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, ids []string) ([]string, error) {
	uids := make([]uuid.UUID, 0, len(ids))
	for _, s := range ids {
		if u, err := uuid.Parse(s); err == nil {
			uids = append(uids, u)
		}
	}
	if len(uids) == 0 {
		return nil, nil
	}
	rows, err := tx.Query(ctx, `select plate from vehicles where tenant_id = $1 and id = any($2) order by plate`, tenantID, uids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// integrationEnvelope é o corpo enviado ao destino.
type integrationEnvelope struct {
	ID         string         `json:"id"`         // identificador desta entrega (igual ao cabeçalho X-Hyperfleet-Delivery)
	EventID    string         `json:"event_id"`   // identificador do fato; igual em todas as repetições
	Event      string         `json:"event"`      // ex.: work_order.created
	OccurredAt string         `json:"occurred_at"`
	Test       bool           `json:"test"`
	Data       map[string]any `json:"data"`
}

func marshalEnvelope(deliveryID, eventID uuid.UUID, eventType string, at time.Time, test bool, data map[string]any) (string, error) {
	b, err := json.Marshal(integrationEnvelope{
		ID: deliveryID.String(), EventID: eventID.String(), Event: eventType,
		OccurredAt: at.UTC().Format(time.RFC3339), Test: test, Data: data,
	})
	return string(b), err
}

// testEventData é o exemplo claramente marcado como teste (todos os valores são fictícios e dizem isso).
func testEventData() map[string]any {
	return map[string]any{
		"aviso":   "TESTE: este é um evento de exemplo enviado pelo botão \"Enviar teste\". Nenhum dado é real.",
		"exemplo": "work_order.created",
		"code":    "TESTE-0000",
		"title":   "Evento de teste",
	}
}
