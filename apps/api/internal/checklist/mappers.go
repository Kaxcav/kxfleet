package checklist

// Helpers pgtype, cursor keyset e mappers dbgen → genapi. Cópias deliberadas
// dos helpers homônimos de catalog/identity (módulos desacoplados).

import (
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"net"
	"net/netip"
	"strconv"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
)

func pgText(s *string) pgtype.Text {
	if s == nil || *s == "" {
		return pgtype.Text{}
	}
	return pgtype.Text{String: *s, Valid: true}
}

func pgInt(i *int) pgtype.Int4 {
	if i == nil {
		return pgtype.Int4{}
	}
	return pgtype.Int4{Int32: int32(*i), Valid: true}
}

func pgTS(t time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: t.UTC(), Valid: true}
}

func pgTSOpt(t *time.Time) pgtype.Timestamptz {
	if t == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: t.UTC(), Valid: true}
}

func timePtr(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	out := t.Time
	return &out
}

func textPtr(t pgtype.Text) *string {
	if !t.Valid {
		return nil
	}
	return &t.String
}

func intPtr(i pgtype.Int4) *int {
	if !i.Valid {
		return nil
	}
	out := int(i.Int32)
	return &out
}

// pgNumeric codifica float32 em numeric sem perder a forma curta (412880.5).
func pgNumeric(f *float32) pgtype.Numeric {
	if f == nil {
		return pgtype.Numeric{}
	}
	var n pgtype.Numeric
	if err := n.Scan(strconv.FormatFloat(float64(*f), 'f', -1, 32)); err != nil {
		return pgtype.Numeric{}
	}
	return n
}

func float32Ptr(n pgtype.Numeric) *float32 {
	if !n.Valid {
		return nil
	}
	f, err := n.Float64Value()
	if err != nil || !f.Valid {
		return nil
	}
	out := float32(f.Float64)
	return &out
}

// parseIP converte RemoteAddr (com ou sem porta) para inet (audit_log.ip).
func parseIP(s string) *netip.Addr {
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

// --- cursor keyset -----------------------------------------------------------
// Cursor opaco: base64url de "<unixnano>|<uuid>" sobre a chave de ordenação
// ((completed_at,id) em checklists, (created_at,id) em nonconformities).

func encodeCursor(ts time.Time, id uuid.UUID) string {
	return base64.RawURLEncoding.EncodeToString(
		[]byte(fmt.Sprintf("%d|%s", ts.UTC().UnixNano(), id.String())))
}

func decodeCursor(c *string) (pgtype.Timestamptz, *uuid.UUID, error) {
	if c == nil || *c == "" {
		return pgtype.Timestamptz{}, nil, nil
	}
	raw, err := base64.RawURLEncoding.DecodeString(*c)
	if err != nil {
		return pgtype.Timestamptz{}, nil, fieldErr("cursor", "cursor inválido")
	}
	s := string(raw)
	sep := -1
	for i := 0; i < len(s); i++ {
		if s[i] == '|' {
			sep = i
			break
		}
	}
	if sep <= 0 {
		return pgtype.Timestamptz{}, nil, fieldErr("cursor", "cursor inválido")
	}
	n, err := strconv.ParseInt(s[:sep], 10, 64)
	if err != nil {
		return pgtype.Timestamptz{}, nil, fieldErr("cursor", "cursor inválido")
	}
	uid, err := uuid.Parse(s[sep+1:])
	if err != nil {
		return pgtype.Timestamptz{}, nil, fieldErr("cursor", "cursor inválido")
	}
	return pgtype.Timestamptz{Time: time.Unix(0, n).UTC(), Valid: true}, &uid, nil
}

// --- mappers dbgen → genapi ---------------------------------------------------

// MapSummary exporta o mapper para o /me/export do identity (Parte 6.5).
func MapSummary(r dbgen.ListChecklistsRow) genapi.ChecklistSummary { return mapChecklistSummary(r) }

func mapChecklistSummary(r dbgen.ListChecklistsRow) genapi.ChecklistSummary {
	origin := r.Origin
	out := genapi.ChecklistSummary{
		Id:                r.ID,
		CompletedAt:       r.CompletedAt.Time,
		StartedAt:         r.StartedAt.Time,
		Result:            genapi.ChecklistResult(r.Result),
		TenantId:          &r.TenantID,
		UnitId:            r.UnitID,
		TemplateVersionId: &r.TemplateVersionID,
		InspectorUserId:   r.InspectorUserID,
		UnitName:          textPtr(r.UnitName),
		InspectorName:     textPtr(pgtype.Text{String: r.InspectorName, Valid: r.InspectorName != ""}),
		Origin:            &origin,
		OdometerKm:        intPtr(r.OdometerKm),
		SubmittedAt:       timePtr(r.SubmittedAt),
	}
	if r.ResponderName != "" {
		responder := r.ResponderName
		out.ResponderName = &responder
	}
	if r.VehiclePlate != "" {
		plate := r.VehiclePlate
		out.VehiclePlate = &plate
	}
	templateID := r.TemplateID
	templateName := r.TemplateName
	nok := int(r.NokCount)
	out.TemplateId = &templateID
	out.TemplateName = &templateName
	out.NokCount = &nok
	out.SyncedAt = timePtr(r.SyncedAt)
	out.Address = summaryAddress(r)
	return out
}

// summaryAddress: nome da filial (unidade) do checklist; sem filial, as
// coordenadas de fim (ou de início) como "lat, lng" com 5 casas. Sem nada, nil.
// Nenhum serviço externo de endereço é chamado.
func summaryAddress(r dbgen.ListChecklistsRow) *string {
	if r.UnitName.Valid && r.UnitName.String != "" {
		name := r.UnitName.String
		return &name
	}
	switch {
	case r.GeoEndLat.Valid && r.GeoEndLng.Valid:
		return formatCoords(r.GeoEndLat.Float64, r.GeoEndLng.Float64)
	case r.GeoStartLat.Valid && r.GeoStartLng.Valid:
		return formatCoords(r.GeoStartLat.Float64, r.GeoStartLng.Float64)
	}
	return nil
}

func formatCoords(lat, lng float64) *string {
	s := fmt.Sprintf("%.5f, %.5f", lat, lng)
	return &s
}

func mapChecklistPhoto(p dbgen.ChecklistPhoto, url *string) genapi.ChecklistPhoto {
	out := genapi.ChecklistPhoto{
		Id:          p.ID,
		ChecklistId: p.ChecklistID,
		ObjectKey:   p.ObjectKey,
		Sha256:      hex.EncodeToString(p.Sha256),
		Bytes:       int(p.Bytes),
		ContentType: genapi.PhotoContentType(p.ContentType),
		Status:      genapi.PhotoStatus(p.Status),
		ItemCode:    textPtr(p.ItemCode),
		TakenAt:     timePtr(p.TakenAt),
		Url:         url,
	}
	if p.Lat.Valid {
		lat := p.Lat.Float64
		out.Lat = &lat
	}
	if p.Lng.Valid {
		lng := p.Lng.Float64
		out.Lng = &lng
	}
	return out
}

// ncColumns são as colunas comuns às três consultas enriquecidas de NC.
type ncColumns struct {
	ID             uuid.UUID
	TenantID       uuid.UUID
	UnitID         *uuid.UUID
	ChecklistID    uuid.UUID
	VehicleID      uuid.UUID
	ItemCode       string
	NcCategoryID   *uuid.UUID
	Severity       string
	Status         string
	WorkOrderID    *uuid.UUID
	ResolvedAt     pgtype.Timestamptz
	ResolvedBy     *uuid.UUID
	Note           pgtype.Text
	CreatedAt      pgtype.Timestamptz
	VehiclePlate   string
	UnitName       pgtype.Text
	NcCategoryCode pgtype.Text
}

func mapNC(r ncColumns) genapi.Nonconformity {
	out := genapi.Nonconformity{
		Id:           r.ID,
		TenantId:     r.TenantID,
		ChecklistId:  r.ChecklistID,
		VehicleId:    r.VehicleID,
		ItemCode:     r.ItemCode,
		Severity:     genapi.Severity(r.Severity),
		Status:       genapi.NCStatus(r.Status),
		CreatedAt:    r.CreatedAt.Time,
		UnitId:       r.UnitID,
		NcCategoryId: r.NcCategoryID,
		WorkOrderId:  r.WorkOrderID,
		ResolvedAt:   timePtr(r.ResolvedAt),
		ResolvedBy:   r.ResolvedBy,
		Note:         textPtr(r.Note),
		UnitName:     textPtr(r.UnitName),
	}
	if r.VehiclePlate != "" {
		plate := r.VehiclePlate
		out.VehiclePlate = &plate
	}
	out.NcCategoryCode = textPtr(r.NcCategoryCode)
	return out
}

func ncFromList(r dbgen.ListNonconformitiesRow) ncColumns {
	return ncColumns{r.ID, r.TenantID, r.UnitID, r.ChecklistID, r.VehicleID, r.ItemCode,
		r.NcCategoryID, r.Severity, r.Status, r.WorkOrderID, r.ResolvedAt, r.ResolvedBy,
		r.Note, r.CreatedAt, r.VehiclePlate, r.UnitName, r.NcCategoryCode}
}

func ncFromGet(r dbgen.GetNonconformityRow) ncColumns {
	return ncColumns{r.ID, r.TenantID, r.UnitID, r.ChecklistID, r.VehicleID, r.ItemCode,
		r.NcCategoryID, r.Severity, r.Status, r.WorkOrderID, r.ResolvedAt, r.ResolvedBy,
		r.Note, r.CreatedAt, r.VehiclePlate, r.UnitName, r.NcCategoryCode}
}

func ncFromChecklist(r dbgen.ListNonconformitiesByChecklistRow) ncColumns {
	return ncColumns{r.ID, r.TenantID, r.UnitID, r.ChecklistID, r.VehicleID, r.ItemCode,
		r.NcCategoryID, r.Severity, r.Status, r.WorkOrderID, r.ResolvedAt, r.ResolvedBy,
		r.Note, r.CreatedAt, r.VehiclePlate, r.UnitName, r.NcCategoryCode}
}

// mapWorkOrder devolve a O.S. no formato do contrato (WorkOrder): a linha vem de service_orders
// e o status já foi traduzido na consulta (open, in_progress, done, cancelled).
func mapWorkOrder(w dbgen.CreateWorkOrderRow) genapi.WorkOrder {
	return genapi.WorkOrder{
		Id:         w.ID,
		TenantId:   w.TenantID,
		UnitId:     w.UnitID,
		VehicleId:  w.VehicleID,
		SourceNcId: w.SourceNcID,
		Status:     genapi.WorkOrderStatus(w.Status),
		Title:      w.Title,
		Note:       textPtr(w.Note),
		CreatedBy:  w.CreatedBy,
		DoneAt:     timePtr(w.DoneAt),
		CreatedAt:  w.CreatedAt.Time,
	}
}
