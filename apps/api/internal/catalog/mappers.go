package catalog

// Helpers pgtype e mappers dbgen → genapi. São cópias deliberadas dos
// helpers homônimos de identity (catalog não importa identity — ciclo).

import (
	"encoding/json"
	"net"
	"net/netip"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	openapi_types "github.com/oapi-codegen/runtime/types"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
)

func pgText(s *string) pgtype.Text {
	if s == nil || *s == "" {
		return pgtype.Text{}
	}
	return pgtype.Text{String: *s, Valid: true}
}

func pgTextVal(s string) pgtype.Text {
	if s == "" {
		return pgtype.Text{}
	}
	return pgtype.Text{String: s, Valid: true}
}

func pgFloat(f *float64) pgtype.Float8 {
	if f == nil {
		return pgtype.Float8{}
	}
	return pgtype.Float8{Float64: *f, Valid: true}
}

func pgInt(i *int) pgtype.Int4 {
	if i == nil {
		return pgtype.Int4{}
	}
	return pgtype.Int4{Int32: int32(*i), Valid: true}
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

func timePtr(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	out := t.Time
	return &out
}

func mapBranding(raw []byte) *genapi.Branding {
	if len(raw) == 0 || string(raw) == "{}" {
		return nil
	}
	var b genapi.Branding
	if err := json.Unmarshal(raw, &b); err != nil {
		return nil
	}
	return &b
}

func mapSettings(raw []byte) *genapi.TenantSettings {
	if len(raw) == 0 {
		return nil
	}
	var s genapi.TenantSettings
	if err := json.Unmarshal(raw, &s); err != nil {
		return nil
	}
	return &s
}

func mapTenant(t dbgen.Tenant) genapi.Tenant {
	out := genapi.Tenant{
		Id:        t.ID,
		PartnerId: t.PartnerID,
		Slug:      t.Slug,
		Name:      t.Name,
		Branding:  mapBranding(t.Branding),
		Settings:  mapSettings(t.Settings),
		Status:    genapi.TenantStatus(t.Status),
		CreatedAt: t.CreatedAt.Time,
	}
	if t.Cnpj.Valid {
		out.Cnpj = &t.Cnpj.String
	}
	out.UpdatedAt = timePtr(t.UpdatedAt)
	if len(t.Features) > 0 && string(t.Features) != "{}" {
		var f map[string]interface{}
		if err := json.Unmarshal(t.Features, &f); err == nil {
			out.Features = &f
		}
	}
	return out
}

func mapUnit(u dbgen.Unit) genapi.Unit {
	out := genapi.Unit{
		Id:        u.ID,
		TenantId:  u.TenantID,
		Code:      u.Code,
		Name:      u.Name,
		Timezone:  u.Timezone,
		CreatedAt: u.CreatedAt.Time,
	}
	if u.Address.Valid {
		out.Address = &u.Address.String
	}
	if u.Lat.Valid {
		out.Lat = &u.Lat.Float64
	}
	if u.Lng.Valid {
		out.Lng = &u.Lng.Float64
	}
	out.UpdatedAt = timePtr(u.UpdatedAt)
	return out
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

func mapUser(u dbgen.User) genapi.User {
	out := genapi.User{
		Id:        u.ID,
		Email:     openapi_types.Email(u.Email),
		Name:      u.Name,
		Status:    genapi.UserStatus(u.Status),
		CreatedAt: u.CreatedAt.Time,
	}
	if u.Phone.Valid {
		out.Phone = &u.Phone.String
	}
	out.LastLoginAt = timePtr(u.LastLoginAt)
	pending := !userHasCredentials(u.Auth)
	out.InvitePending = &pending
	return out
}

func mapMembership(m dbgen.Membership) genapi.Membership {
	out := genapi.Membership{
		Id:        m.ID,
		Role:      genapi.MembershipRole(m.Role),
		ScopeId:   m.ScopeID,
		ScopeType: genapi.ScopeType(m.ScopeType),
		TenantId:  m.TenantID,
	}
	uid := m.UserID
	out.UserId = &uid
	return out
}

func mapTemplate(t dbgen.ChecklistTemplate) genapi.Template {
	out := genapi.Template{
		Id:             t.ID,
		TenantId:       t.TenantID,
		Name:           t.Name,
		Kind:           genapi.TemplateKind(t.Kind),
		Status:         genapi.TemplateStatus(t.Status),
		CurrentVersion: int(t.CurrentVersion),
		CreatedAt:      t.CreatedAt.Time,
	}
	out.UpdatedAt = timePtr(t.UpdatedAt)
	return out
}

func mapTemplateVersion(v dbgen.ChecklistTemplateVersion) genapi.TemplateVersion {
	out := genapi.TemplateVersion{
		Id:          v.ID,
		TemplateId:  v.TemplateID,
		Version:     int(v.Version),
		Status:      genapi.TemplateVersionStatus(v.Status),
		PublishedBy: v.PublishedBy,
		CreatedAt:   v.CreatedAt.Time,
	}
	if len(v.Schema) > 0 {
		_ = json.Unmarshal(v.Schema, &out.Schema)
	}
	if out.Schema.Sections == nil {
		out.Schema.Sections = []genapi.TemplateSectionDef{}
	}
	out.PublishedAt = timePtr(v.PublishedAt)
	out.SupersededAt = timePtr(v.SupersededAt)
	return out
}

func mapNCCategory(c dbgen.NcCategory) genapi.NCCategory {
	out := genapi.NCCategory{
		Id:       c.ID,
		TenantId: c.TenantID,
		Code:     c.Code,
		Label:    c.Label,
	}
	if c.Group.Valid {
		out.Group = &c.Group.String
	}
	return out
}
