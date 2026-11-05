package metrics

// Handlers strict da Etapa 6 + helpers compartilhados (authz por papel,
// tradução de erros para Problem da Parte 8.5). identity.NewMux compõe
// estes handlers sobre os stubs 501 (combinedHandlers).

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"

	"github.com/google/uuid"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

// API implementa as operações de métricas/alertas da StrictServerInterface.
type API struct {
	svc *Service
}

func NewAPI(svc *Service) *API { return &API{svc: svc} }

// problemOf traduz erros de domínio em Problem RFC 9457 (Parte 8.5).
func problemOf(err error) genapi.Problem {
	status, code, title := 500, httpx.CodeInternal, "Erro interno"
	var detail string
	var vErr *ValidationError
	switch {
	case errors.As(err, &vErr):
		status, code, title = 400, httpx.CodeValidationFailed, "Requisição inválida"
	case errors.Is(err, ErrNotFound):
		status, code, title = 404, httpx.CodeNotFound, "Não encontrado"
	case errors.Is(err, ErrForbidden):
		status, code, title = 403, httpx.CodeForbidden, "Acesso negado"
	case errors.Is(err, ErrConflict):
		status, code, title = 409, httpx.CodeConflict, "Conflito"
	}
	p := genapi.Problem{Type: "urn:kxfleet:" + code, Title: title, Status: status}
	if detail != "" {
		p.Detail = &detail
	}
	if vErr != nil && len(vErr.Fields) > 0 {
		p.Errors = &vErr.Fields
	}
	return p
}

// ValidationError carrega os field errors do Problem 400 (Parte 8.5).
type ValidationError struct {
	Fields []genapi.FieldError
}

func (e *ValidationError) Error() string {
	if len(e.Fields) == 0 {
		return "metrics: validação falhou"
	}
	return "metrics: validação falhou: " + e.Fields[0].Field + ": " + e.Fields[0].Message
}

func fieldErr(field, msg string) *ValidationError {
	return &ValidationError{Fields: []genapi.FieldError{{Field: field, Message: msg}}}
}

func remoteIP(ctx context.Context) string {
	if parts := httpx.HTTPPartsFrom(ctx); parts != nil && parts.Request != nil {
		addr := parts.Request.RemoteAddr
		if host, _, err := net.SplitHostPort(addr); err == nil {
			return host
		}
		return addr
	}
	return ""
}

// --- authz (matriz da Etapa 6) ----------------------------------------------------

// canViewDashboards: /today e /dashboards são a superfície de viewer,
// manager, tenant_admin e partner_admin — inspector/driver não acessam.
func canViewDashboards(p httpx.Principal) bool {
	return p.HasRole(genapi.MembershipRoleViewer, genapi.MembershipRoleManager,
		genapi.MembershipRoleTenantAdmin)
}

// canManageAlerts: leitura de alertas/regras e ack/resolve (manager+).
func canManageAlerts(p httpx.Principal) bool {
	return p.HasRole(genapi.MembershipRoleManager, genapi.MembershipRoleTenantAdmin)
}

// canWriteAlertRules: CRUD de regras (tenant_admin/partner_admin).
func canWriteAlertRules(p httpx.Principal) bool {
	return p.HasRole(genapi.MembershipRoleTenantAdmin)
}

// isTenantWide informa se o principal enxerga o tenant inteiro.
func isTenantWide(p httpx.Principal) bool {
	if p.HasRole(genapi.MembershipRoleTenantAdmin) {
		return true
	}
	for _, m := range p.Memberships {
		if m.ScopeType == "tenant" && m.TenantID != nil && *m.TenantID == p.ActiveTenantID {
			return true
		}
	}
	return false
}

// scopeFilter resolve a lista efetiva de unidades das consultas:
//   - tenant-wide sem ?unit → nil (sem filtro; as queries tratam vazio=nil);
//   - tenant-wide com ?unit → [unit];
//   - unit-scoped sem ?unit → as unidades do escopo;
//   - unit-scoped com ?unit → [unit] se pertencer ao escopo, senão erro.
//
// A lista vazia não-nil significa "nenhuma unidade no escopo" — o chamador
// responde vazio sem tocar o banco (convenção do catálogo).
func scopeFilter(p httpx.Principal, unit *uuid.UUID) ([]uuid.UUID, error) {
	if isTenantWide(p) {
		if unit != nil {
			return []uuid.UUID{*unit}, nil
		}
		return nil, nil
	}
	if unit != nil {
		for _, id := range p.Scope.UnitIDs {
			if id == *unit {
				return []uuid.UUID{*unit}, nil
			}
		}
		return nil, ErrForbidden
	}
	return p.Scope.UnitIDs, nil
}

// insertAudit grava a trilha na transação do fato (mesmo helper dos demais
// módulos; duplicado para manter os pacotes desacoplados).
func insertAudit(ctx context.Context, q *dbgen.Queries, tenantID, actorID uuid.UUID, action, targetType string, targetID uuid.UUID, diff any, ip string) error {
	var diffJSON []byte
	if diff != nil {
		b, err := json.Marshal(diff)
		if err != nil {
			return fmt.Errorf("audit: serializar diff: %w", err)
		}
		diffJSON = b
	}
	var tenant *uuid.UUID
	if tenantID != uuid.Nil {
		tenant = &tenantID
	}
	var target *uuid.UUID
	if targetID != uuid.Nil {
		target = &targetID
	}
	_, err := q.InsertAuditLog(ctx, dbgen.InsertAuditLogParams{
		TenantID:    tenant,
		ActorUserID: &actorID,
		Action:      action,
		TargetType:  targetType,
		TargetID:    target,
		Diff:        diffJSON,
		Ip:          parseIPAddr(ip),
	})
	if err != nil {
		return fmt.Errorf("audit: inserir: %w", err)
	}
	return nil
}
