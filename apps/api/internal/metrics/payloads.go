package metrics

// Payloads dos eventos de domínio consumidos pela Etapa 6 (catálogo da
// Parte 3.4; emitidos por checklist/ingest.go, checklist/nc.go,
// catalog/vehicles.go e pelos próprios consumidores metrics/alerts).

import (
	"encoding/json"
	"fmt"
	"time"

	"github.com/google/uuid"
)

type checklistSubmittedPayload struct {
	UnitID          uuid.UUID   `json:"unit_id"`
	VehicleIDs      []uuid.UUID `json:"vehicle_ids"`
	InspectorUserID string      `json:"inspector_user_id"`
	Result          string      `json:"result"`
	CompletedAt     string      `json:"completed_at"`
	ItemCount       int         `json:"item_count"`
	NokCount        int         `json:"nok_count"`
	// nil no primeiro checklist do veículo (ingest emite JSON null).
	DaysSincePrev *int32 `json:"days_since_prev"`
}

type nonconformityEventPayload struct {
	ChecklistID  uuid.UUID  `json:"checklist_id"`
	VehicleID    uuid.UUID  `json:"vehicle_id"`
	UnitID       *uuid.UUID `json:"unit_id"`
	ItemCode     string     `json:"item_code"`
	NcCategoryID *uuid.UUID `json:"nc_category_id"`
	Severity     string     `json:"severity"`
}

type vehicleStateEventPayload struct {
	VehicleID uuid.UUID  `json:"vehicle_id"`
	UnitID    *uuid.UUID `json:"unit_id"`
	Reason    string     `json:"reason"`
	By        string     `json:"by"`
}

type vehicleCreatedPayload struct {
	VehicleID uuid.UUID  `json:"vehicle_id"`
	UnitID    *uuid.UUID `json:"unit_id"`
}

type photoUploadedPayload struct {
	ChecklistID uuid.UUID `json:"checklist_id"`
	PhotoID     uuid.UUID `json:"photo_id"`
}

// parsePayload decodifica ev.Payload (jsonb) no tipo informado.
func parsePayload[T any](raw []byte, out *T) error {
	if err := json.Unmarshal(raw, out); err != nil {
		return fmt.Errorf("payload inválido: %w", err)
	}
	return nil
}

// parseCompletedAt lê o completed_at RFC3339Nano emitido pela ingestão.
func parseCompletedAt(s string) (time.Time, error) {
	t, err := time.Parse(time.RFC3339Nano, s)
	if err != nil {
		return time.Time{}, fmt.Errorf("completed_at inválido %q: %w", s, err)
	}
	return t, nil
}
