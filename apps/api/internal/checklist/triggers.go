package checklist

// triggers.go — gatilho update_custom_field_code (SPEC §5): a resposta de um
// item alcançável atualiza o veículo PRIMÁRIO na mesma transação da ingestão.

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strconv"

	"github.com/google/uuid"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
)

// OdometerFieldCode é o código especial que atualiza o odômetro oficial.
const OdometerFieldCode = "odometer_km"

// triggerValue extrai o valor que o item grava no campo do veículo. ok=false
// quando o tipo/resposta não carrega valor utilizável. A fonte do valor é
// decidida pelo TIPO do item, não pelo que veio preenchido: em escolha e em
// apontamentos o value_text é a observação do vistoriador (resposta de
// atenção), nunca a resposta — gravá-lo no campo do veículo seria um erro.
func triggerValue(rule ItemRule, it genapi.SyncItem) (value any, number *float32, ok bool) {
	switch rule.Type {
	case genapi.SingleChoice, genapi.Dropdown, genapi.OsCategory:
		if it.ValueOptions != nil && len(*it.ValueOptions) == 1 {
			return (*it.ValueOptions)[0], nil, true
		}
		return nil, nil, false
	case genapi.Number, genapi.Decimal, genapi.Currency, genapi.HourMeter, genapi.Rating:
		if it.ValueNumber != nil {
			n := *it.ValueNumber
			return json.Number(strconv.FormatFloat(float64(n), 'f', -1, 32)), &n, true
		}
		return nil, nil, false
	case genapi.Text, genapi.LongText, genapi.EmailAddress, genapi.ScanCode, genapi.PlateChassis,
		genapi.SelectPlate, genapi.DateOnly, genapi.DateTime, genapi.TimeOnly:
		if it.ValueText != nil && *it.ValueText != "" {
			return *it.ValueText, nil, true
		}
		return nil, nil, false
	}
	return nil, nil, false
}

// applyCustomFieldTriggers aplica os gatilhos dos itens respondidos e grava a
// auditoria checklist.custom_field_update (uma por checklist, sem valores).
// Itens fora do caminho já foram rejeitados antes; itens confidenciais (do
// template ou marcados em runtime) nunca disparam.
func applyCustomFieldTriggers(ctx context.Context, q *dbgen.Queries, tenantID, actorID, checklistID, vehicleID uuid.UUID, rules map[string]ItemRule, items []genapi.SyncItem) error {
	fields := map[string]any{}
	var changed []string
	for _, it := range items {
		rule := rules[schemaKey(it.SectionCode, it.ItemCode)]
		code := rule.UpdateCustomFieldCode
		if code == "" || rule.Confidential || (it.Confidential != nil && *it.Confidential) {
			continue
		}
		value, number, ok := triggerValue(rule, it)
		if !ok {
			continue
		}
		if code == OdometerFieldCode {
			if number == nil {
				continue
			}
			km := math.Round(float64(*number))
			if km < 0 || km > math.MaxInt32 {
				continue
			}
			rows, err := q.RaiseVehicleOdometer(ctx, dbgen.RaiseVehicleOdometerParams{
				ID: vehicleID, OdometerKm: int32(km)})
			if err != nil {
				return fmt.Errorf("ingest: atualizar odômetro: %w", err)
			}
			if rows > 0 {
				changed = append(changed, code)
			}
			continue
		}
		fields[code] = value
		changed = append(changed, code)
	}
	if len(fields) > 0 {
		raw, err := json.Marshal(fields)
		if err != nil {
			return fmt.Errorf("ingest: serializar campos customizados: %w", err)
		}
		if err := q.MergeVehicleCustomFields(ctx, dbgen.MergeVehicleCustomFieldsParams{
			ID: vehicleID, Fields: raw}); err != nil {
			return fmt.Errorf("ingest: atualizar campos customizados: %w", err)
		}
	}
	if len(changed) == 0 {
		return nil
	}
	sort.Strings(changed)
	return insertAudit(ctx, q, tenantID, actorID, "checklist.custom_field_update", "vehicle", vehicleID,
		map[string]any{"checklist_id": checklistID.String(), "codes": changed}, remoteIP(ctx))
}
