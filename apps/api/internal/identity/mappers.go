package identity

import (
	"encoding/json"
	"net"
	"net/netip"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	openapi_types "github.com/oapi-codegen/runtime/types"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
)

// helpers pgtype (sqlc mapeia colunas nullable para pgtype.*)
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

func pgTS(t time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: t, Valid: true}
}

// parseIP converte RemoteAddr (com ou sem porta) para inet.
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

// mappers dbgen → genapi (tipos do contrato OpenAPI).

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
	if u.LastLoginAt.Valid {
		t := u.LastLoginAt.Time
		out.LastLoginAt = &t
	}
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

func mapDevice(d dbgen.Device) genapi.Device {
	out := genapi.Device{
		Id:        d.ID,
		UserId:    d.UserID,
		Platform:  d.Platform,
		TenantId:  d.TenantID,
		CreatedAt: d.CreatedAt.Time,
	}
	if d.AppVersion.Valid {
		out.AppVersion = &d.AppVersion.String
	}
	if d.PushToken.Valid {
		out.PushToken = &d.PushToken.String
	}
	if d.LastSeenAt.Valid {
		t := d.LastSeenAt.Time
		out.LastSeenAt = &t
	}
	return out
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
	if t.UpdatedAt.Valid {
		ut := t.UpdatedAt.Time
		out.UpdatedAt = &ut
	}
	if len(t.Features) > 0 && string(t.Features) != "{}" {
		var f map[string]interface{}
		if err := json.Unmarshal(t.Features, &f); err == nil {
			out.Features = &f
		}
	}
	return out
}

func mapTenantSummary(t dbgen.Tenant) genapi.TenantSummary {
	return genapi.TenantSummary{
		Id:       t.ID,
		Slug:     t.Slug,
		Name:     t.Name,
		Branding: mapBranding(t.Branding),
	}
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
	if u.UpdatedAt.Valid {
		t := u.UpdatedAt.Time
		out.UpdatedAt = &t
	}
	return out
}

func mapAuditEntry(a dbgen.AuditLog) genapi.AuditEntry {
	out := genapi.AuditEntry{
		Id:          a.ID,
		Action:      a.Action,
		TargetType:  a.TargetType,
		ActorUserId: a.ActorUserID,
		TargetId:    a.TargetID,
		CreatedAt:   a.CreatedAt.Time,
	}
	if a.Ip != nil {
		ip := a.Ip.String()
		out.Ip = &ip
	}
	if len(a.Diff) > 0 {
		var d map[string]interface{}
		if err := json.Unmarshal(a.Diff, &d); err == nil {
			out.Diff = &d
		}
	}
	return out
}

// derivePermissions aplica a matriz da Parte 6.2 às memberships no tenant
// ativo. Curingas seguem o formato da tabela ("*", "read:*", "users:*").
func derivePermissions(memberships []dbgen.Membership, activeTenantID uuid.UUID) []string {
	set := map[string]struct{}{}
	add := func(perms ...string) {
		for _, p := range perms {
			set[p] = struct{}{}
		}
	}
	for _, m := range memberships {
		inTenant := m.TenantID != nil && *m.TenantID == activeTenantID
		switch m.Role {
		case "partner_admin":
			if m.ScopeType == "partner" {
				add("tenants:create", "branding:*", "users:*", "read:*")
				// dentro de um tenant ativo age como tenant_admin (6.2)
				if activeTenantID != uuid.Nil {
					add("*")
				}
			}
		case "tenant_admin":
			if inTenant {
				add("*")
			}
		case "manager":
			if inTenant {
				add("read:*", "nc:manage", "work_orders:manage", "alerts:manage",
					"vehicles:block", "vehicles:unblock", "templates:read")
			}
		case "inspector", "driver":
			if inTenant {
				add("checklists:create", "checklists:read_own", "vehicles:read", "templates:read")
			}
		case "viewer":
			if inTenant {
				add("read:*")
			}
		}
	}
	perms := make([]string, 0, len(set))
	for p := range set {
		perms = append(perms, p)
	}
	// ordem estável para respostas determinísticas
	for i := 0; i < len(perms); i++ {
		for j := i + 1; j < len(perms); j++ {
			if perms[j] < perms[i] {
				perms[i], perms[j] = perms[j], perms[i]
			}
		}
	}
	return perms
}

// derivePermissionsWithConfidential acrescenta "lgpd:reveal_confidential" às
// permissões derivadas quando a pessoa tem a permissão "Ver dados protegidos"
// na empresa ativa (e ainda não tem o curinga "*" de administrador).
func derivePermissionsWithConfidential(memberships []dbgen.Membership, activeTenantID uuid.UUID, revealConfidential bool) []string {
	perms := derivePermissions(memberships, activeTenantID)
	if !revealConfidential {
		return perms
	}
	for _, perm := range perms {
		if perm == "*" || perm == "lgpd:reveal_confidential" {
			return perms
		}
	}
	perms = append(perms, "lgpd:reveal_confidential")
	for i := 0; i < len(perms); i++ {
		for j := i + 1; j < len(perms); j++ {
			if perms[j] < perms[i] {
				perms[i], perms[j] = perms[j], perms[i]
			}
		}
	}
	return perms
}
