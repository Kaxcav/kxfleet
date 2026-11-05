package metrics

// Helpers pgtype e mappers dbgen → genapi (cópias deliberadas das convenções
// de catalog/identity — os módulos não se importam).

import (
	"encoding/json"
	"net"
	"net/netip"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
)

func timePtr(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	out := t.Time
	return &out
}

// parseIPAddr converte RemoteAddr (com ou sem porta) para inet (audit_log.ip).
func parseIPAddr(s string) *netip.Addr {
	if s == "" {
		return nil
	}
	host, _, err := net.SplitHostPort(s)
	if err != nil {
		host = s
	}
	addr, err := netip.ParseAddr(host)
	if err != nil {
		return nil
	}
	return &addr
}

func mapVehicle(v dbgen.Vehicle) genapi.Vehicle {
	out := genapi.Vehicle{
		Id:        v.ID,
		TenantId:  v.TenantID,
		UnitId:    v.UnitID,
		Plate:     v.Plate,
		Kind:      genapi.VehicleKind(v.Kind),
		Status:    genapi.VehicleStatus(v.Status),
		QrCode:    v.QrCode,
		CreatedAt: v.CreatedAt.Time,
	}
	if v.Brand.Valid {
		out.Brand = &v.Brand.String
	}
	if v.Model.Valid {
		out.Model = &v.Model.String
	}
	if v.Year.Valid {
		y := int(v.Year.Int32)
		out.Year = &y
	}
	if v.FleetNumber.Valid {
		out.FleetNumber = &v.FleetNumber.String
	}
	if v.OdometerKm.Valid {
		km := int(v.OdometerKm.Int32)
		out.OdometerKm = &km
	}
	out.UpdatedAt = timePtr(v.UpdatedAt)
	if len(v.Metadata) > 0 && string(v.Metadata) != "{}" {
		var m map[string]interface{}
		if err := json.Unmarshal(v.Metadata, &m); err == nil {
			out.Metadata = &m
		}
	}
	return out
}

// mapAlertRule: params/units viram objetos/array não-nulos (spec 3.4).
func mapAlertRule(r dbgen.AlertRule) genapi.AlertRule {
	params := map[string]interface{}{}
	_ = json.Unmarshal(r.Params, &params)
	channels := []genapi.NotificationChannel{}
	for _, c := range r.Channels {
		channels = append(channels, genapi.NotificationChannel(c))
	}
	unitIDs := r.UnitIds
	if unitIDs == nil {
		unitIDs = []uuid.UUID{}
	}
	return genapi.AlertRule{
		Id:        r.ID,
		TenantId:  r.TenantID,
		Name:      r.Name,
		Type:      genapi.AlertRuleType(r.Type),
		Params:    &params,
		Channels:  channels,
		UnitIds:   unitIDs,
		Enabled:   r.Enabled,
		CreatedAt: r.CreatedAt.Time,
		UpdatedAt: timePtr(r.UpdatedAt),
	}
}

// mapAlert monta o Alert do contrato; ruleName/subjectLabel são enriquecidos
// pelo chamador (join por tipo de sujeito).
func mapAlert(a dbgen.Alert, ruleName, subjectLabel *string) genapi.Alert {
	var expl genapi.AlertExplanation
	if len(a.Explanation) > 0 {
		var raw map[string]any
		if err := json.Unmarshal(a.Explanation, &raw); err == nil {
			expl.Baseline = floatPtr(raw["baseline"])
			expl.Observed = floatPtr(raw["observed"])
			expl.Threshold = floatPtr(raw["threshold"])
			if w, ok := raw["window"].(string); ok && w != "" {
				expl.Window = &w
			}
		}
	}
	return genapi.Alert{
		Id:             a.ID,
		TenantId:       a.TenantID,
		RuleId:         a.RuleID,
		RuleName:       ruleName,
		UnitId:         a.UnitID,
		SubjectType:    genapi.AlertSubjectType(a.SubjectType),
		SubjectId:      a.SubjectID,
		SubjectLabel:   subjectLabel,
		Severity:       genapi.Severity(a.Severity),
		Status:         genapi.AlertStatus(a.Status),
		Explanation:    expl,
		TriggeredAt:    a.TriggeredAt.Time,
		AcknowledgedBy: a.AcknowledgedBy,
		AcknowledgedAt: timePtr(a.AcknowledgedAt),
		ResolvedAt:     timePtr(a.ResolvedAt),
	}
}

func floatPtr(v any) *float32 {
	switch n := v.(type) {
	case float64:
		f := float32(n)
		return &f
	case int:
		f := float32(n)
		return &f
	}
	return nil
}
