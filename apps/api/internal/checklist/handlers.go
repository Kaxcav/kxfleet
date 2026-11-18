package checklist

// Handlers strict da Etapa 5 + helpers compartilhados (authz por papel,
// paginação keyset, auditoria, tradução de erros para Problem da Parte 8.5).
// identity.NewMux compõe estes handlers sobre os stubs 501 (combinedHandlers).

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

// API implementa as operações de checklist da StrictServerInterface; o nome
// evita colisão com identity.Handlers e catalog.API no embedding.
type API struct {
	svc *Service
}

func NewAPI(svc *Service) *API { return &API{svc: svc} }

// problemOf traduz erros de domínio em Problem RFC 9457 (Parte 8.5).
func problemOf(err error) genapi.Problem {
	status, code, title := 500, httpx.CodeInternal, "Erro interno"
	var detail string
	var vErr *ValidationError
	var hErr *HashMismatchError
	switch {
	case errors.As(err, &vErr):
		status, code, title = 400, httpx.CodeValidationFailed, "Requisição inválida"
	case errors.As(err, &hErr):
		status, code, title = 422, "payload_hash_mismatch", "Integridade do payload falhou"
		detail = "payload_hash divergente do conteúdo canônico (JCS) do checklist " + hErr.ClientID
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

// --- authz (Parte 6.2) ---------------------------------------------------------

// canSubmit: /sync/batches e /photos/* são papéis operacionais de campo
// (inspector/driver) ou administrativos do tenant (6.2).
func canSubmit(p httpx.Principal) bool {
	return p.HasRole(genapi.MembershipRoleInspector, genapi.MembershipRoleDriver,
		genapi.MembershipRoleTenantAdmin)
}

// canReadAll: leitura de checklists do tenant inteiro (manager/viewer de
// tenant, tenant_admin, partner_admin). Unit-scoped usa scopeUnitIDs.
func canManageNC(p httpx.Principal) bool {
	return p.HasRole(genapi.MembershipRoleTenantAdmin, genapi.MembershipRoleManager)
}

// canReadNC: GET /nonconformities exige nc:read — manager/tenant_admin/
// partner_admin/viewer (inspector e driver não veem NCs, 6.2).
func canReadNC(p httpx.Principal) bool {
	return p.HasRole(genapi.MembershipRoleTenantAdmin, genapi.MembershipRoleManager,
		genapi.MembershipRoleViewer)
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

// isFieldRole: inspector/driver leem apenas os próprios checklists
// (read_own), mesmo com membership de tenant.
func isFieldRole(p httpx.Principal) bool {
	return p.HasRole(genapi.MembershipRoleInspector, genapi.MembershipRoleDriver) &&
		!p.HasRole(genapi.MembershipRoleTenantAdmin, genapi.MembershipRoleManager, genapi.MembershipRoleViewer)
}

// scopeUnitIDs devolve nil para tenant-wide (sem filtro) ou a lista de
// unidades do escopo; unit-scoped sem unidades → lista vazia não-nil (o
// handler responde página vazia sem tocar o banco).
func scopeUnitIDs(p httpx.Principal) []uuid.UUID {
	if isTenantWide(p) {
		return nil
	}
	return p.Scope.UnitIDs
}

// inUnitScope checa se unitID pertence ao escopo do principal (mutações).
func inUnitScope(p httpx.Principal, unitID *uuid.UUID) bool {
	if isTenantWide(p) {
		return true
	}
	if unitID == nil {
		return false
	}
	for _, id := range p.Scope.UnitIDs {
		if id == *unitID {
			return true
		}
	}
	return false
}

// --- paginação -----------------------------------------------------------------

func pageLimit(l *int) int {
	if l != nil && *l > 0 && *l <= 200 {
		return *l
	}
	return 50
}

// --- auditoria ----------------------------------------------------------------

// insertAudit grava a trilha na transação do fato (mesmo helper de identity/
// catalog; duplicado para manter os módulos desacoplados).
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
	// ator nulo = ação sem usuário (resposta por link, aberta por terceiro)
	var actor *uuid.UUID
	if actorID != uuid.Nil {
		actor = &actorID
	}
	_, err := q.InsertAuditLog(ctx, dbgen.InsertAuditLogParams{
		TenantID:    tenant,
		ActorUserID: actor,
		Action:      action,
		TargetType:  targetType,
		TargetID:    target,
		Diff:        diffJSON,
		Ip:          parseIP(ip),
	})
	if err != nil {
		return fmt.Errorf("audit: inserir: %w", err)
	}
	return nil
}

// isUniqueViolation identifica 23505 (ex.: replay concorrente de batch).
func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

// isNoRows detecta "não encontrado" de queries :one.
func isNoRows(err error) bool { return errors.Is(err, pgx.ErrNoRows) }
