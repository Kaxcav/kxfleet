package httpx

import (
	"context"
	"net/http"
	"time"

	"github.com/google/uuid"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	kxdb "kxfleet/api/internal/platform/db"
)

// Principal é a identidade resolvida a cada request (Parte 6.2):
// memberships SEMPRE relidas do banco (nunca do token), tenant ativo
// validado contra elas, e o Scope pronto para db.WithRequestTx.
type Principal struct {
	UserID         uuid.UUID
	Memberships    []dbgen.Membership
	ActiveTenantID uuid.UUID
	PartnerID      uuid.UUID
	Scope          kxdb.Scope
	// AuthMethod: "cookie" (web) ou "bearer" (mobile).
	AuthMethod string
	// DeviceID presente no access token mobile (claim dev).
	DeviceID *uuid.UUID
	// SessionID/CSRFToken presentes na autenticação por cookie.
	SessionID string
	CSRFToken string
	// SessionCreatedAt: quando a sessão por cookie foi iniciada (zero em bearer);
	// usado na confirmação de identidade de contas só com SSO.
	SessionCreatedAt time.Time
	// RevealConfidential: permissão "Ver dados protegidos" ativa para a pessoa
	// na empresa corrente (concedida por pessoa na empresa ou pelo grupo do
	// departamento no login único da Microsoft).
	RevealConfidential bool
}

type principalCtxKey struct{}

// WithPrincipal guarda o Principal no contexto do request.
func WithPrincipal(ctx context.Context, p Principal) context.Context {
	return context.WithValue(ctx, principalCtxKey{}, p)
}

// PrincipalFrom recupera o Principal do contexto (false quando ausente —
// rota pública ou middleware de auth não aplicado).
func PrincipalFrom(ctx context.Context) (Principal, bool) {
	p, ok := ctx.Value(principalCtxKey{}).(Principal)
	return p, ok
}

// HasRole informa se alguma membership ativa no tenant corrente tem um dos
// papéis informados; partner_admin sempre conta como admin de tenant
// (Parte 6.2: "dentro de um tenant ativo age como tenant_admin").
func (p Principal) HasRole(roles ...genapi.MembershipRole) bool {
	for _, m := range p.Memberships {
		role := genapi.MembershipRole(m.Role)
		if m.ScopeType == "partner" && role == genapi.MembershipRolePartnerAdmin {
			for _, want := range roles {
				if want == genapi.MembershipRolePartnerAdmin || want == genapi.MembershipRoleTenantAdmin {
					return true
				}
			}
			continue
		}
		if m.TenantID == nil || *m.TenantID != p.ActiveTenantID {
			continue
		}
		for _, want := range roles {
			if role == want {
				return true
			}
		}
	}
	return false
}

// CanRevealConfidential informa se o principal pode revelar dados sigilosos
// (break-glass do cofre LGPD, req. 7): administrador da empresa/parceiro ou
// pessoa com a permissão "Ver dados protegidos" na empresa ativa (concedida
// individualmente em user_confidential_access ou via grupo do departamento no SSO).
func (p Principal) CanRevealConfidential() bool {
	return p.HasRole(genapi.MembershipRoleTenantAdmin) || p.RevealConfidential
}

// IsPartnerAdmin informa se o usuário tem membership partner_admin.
func (p Principal) IsPartnerAdmin() bool {
	for _, m := range p.Memberships {
		if m.ScopeType == "partner" && m.Role == "partner_admin" {
			return true
		}
	}
	return false
}

// Transporta o *http.Request e o ResponseWriter aos handlers strict (o
// strict server do oapi-codegen só entrega ctx + request object; cookies,
// Set-Cookie e IP de auditoria precisam dos originais). Injetado pelo
// StrictMiddleware em identity.server.
type httpCtxKey struct{}

// HTTPParts carrega request e response writer originais.
type HTTPParts struct {
	Request *http.Request
	Writer  http.ResponseWriter
}

// WithHTTPParts guarda as partes HTTP no contexto.
func WithHTTPParts(ctx context.Context, parts HTTPParts) context.Context {
	return context.WithValue(ctx, httpCtxKey{}, parts)
}

// HTTPPartsFrom recupera as partes HTTP (nil fora do pipeline strict).
func HTTPPartsFrom(ctx context.Context) *HTTPParts {
	p, _ := ctx.Value(httpCtxKey{}).(HTTPParts)
	if p.Request == nil {
		return nil
	}
	return &p
}
