package catalog

// Acesso a formulários por usuário (onda 4) — GET /templates/{id},
// GET|PUT /users/{id}/template-access e o filtro de /sync/reference.
// Sem registro = all_templates (comportamento original). A ingestão de
// checklists NÃO consulta este acesso: o app pode ter iniciado o
// preenchimento antes da mudança e nunca se perde um checklist.

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

const (
	accessAll      = "all_templates"
	accessSelected = "selected_templates"
	accessNone     = "no_templates"
)

// normalizeTemplateAccess valida mode/template_ids do PUT. Em
// selected_templates devolve os ids sem repetição (ordem preservada); nos
// demais modos, a lista é descartada (gravada vazia).
func normalizeTemplateAccess(mode string, ids []uuid.UUID) (string, []uuid.UUID, error) {
	switch mode {
	case accessAll, accessNone:
		return mode, []uuid.UUID{}, nil
	case accessSelected:
		seen := make(map[uuid.UUID]bool, len(ids))
		out := make([]uuid.UUID, 0, len(ids))
		for _, id := range ids {
			if !seen[id] {
				seen[id] = true
				out = append(out, id)
			}
		}
		return mode, out, nil
	default:
		return "", nil, fieldErr("mode", "mode deve ser all_templates, selected_templates ou no_templates")
	}
}

// templateVisible aplica o acesso a um template. Sem registro (acc == nil)
// ou all_templates: visível.
func templateVisible(acc *dbgen.UserTemplateAccess, templateID uuid.UUID) bool {
	if acc == nil {
		return true
	}
	switch acc.Mode {
	case accessNone:
		return false
	case accessSelected:
		for _, id := range acc.TemplateIds {
			if id == templateID {
				return true
			}
		}
		return false
	default:
		return true
	}
}

// accessRestricted: só inspector/driver sem papel administrativo
// (tenant_admin, partner_admin, manager) passam pelo filtro.
func accessRestricted(p httpx.Principal) bool {
	if p.HasRole(genapi.MembershipRoleTenantAdmin, genapi.MembershipRolePartnerAdmin, genapi.MembershipRoleManager) {
		return false
	}
	return p.HasRole(genapi.MembershipRoleInspector, genapi.MembershipRoleDriver)
}

func mapTemplateAccess(a *dbgen.UserTemplateAccess) genapi.UserTemplateAccess {
	if a == nil {
		return genapi.UserTemplateAccess{Mode: accessAll, TemplateIds: ptr([]openapi_types.UUID{})}
	}
	ids := make([]openapi_types.UUID, len(a.TemplateIds))
	copy(ids, a.TemplateIds)
	return genapi.UserTemplateAccess{Mode: a.Mode, TemplateIds: &ids}
}

// loadTemplateAccess devolve nil quando o usuário não tem registro.
func loadTemplateAccess(ctx context.Context, q *dbgen.Queries, tenantID, userID uuid.UUID) (*dbgen.UserTemplateAccess, error) {
	a, err := q.GetUserTemplateAccess(ctx, dbgen.GetUserTemplateAccessParams{TenantID: tenantID, UserID: userID})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("template access: ler: %w", err)
	}
	return &a, nil
}

// GetTemplate — GET /templates/{id}: qualquer papel autenticado no tenant.
func (h *API) GetTemplate(ctx context.Context, request genapi.GetTemplateRequestObject) (genapi.GetTemplateResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.GetTemplate401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	var out genapi.Template
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		t, err := q.GetTemplate(ctx, request.Id)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && t.TenantID != p.ActiveTenantID) {
			return ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("template: ler: %w", err)
		}
		out = mapTemplate(t)
		one := []genapi.Template{out}
		if err := enrichTemplates(ctx, q, p.ActiveTenantID, one); err != nil {
			return err
		}
		out = one[0]
		return nil
	})
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return genapi.GetTemplate404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		}
		return nil, fmt.Errorf("handler get template: %w", err)
	}
	return genapi.GetTemplate200JSONResponse(out), nil
}

// GetUserTemplateAccess — GET /users/{id}/template-access: admin do tenant
// ou o próprio usuário. Usuário fora do tenant ativo → 404.
func (h *API) GetUserTemplateAccess(ctx context.Context, request genapi.GetUserTemplateAccessRequestObject) (genapi.GetUserTemplateAccessResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.GetUserTemplateAccess401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) && p.UserID != request.Id {
		return genapi.GetUserTemplateAccess403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	var out genapi.UserTemplateAccess
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		if err := requireTenantUser(ctx, q, p.ActiveTenantID, request.Id); err != nil {
			return err
		}
		a, err := loadTemplateAccess(ctx, q, p.ActiveTenantID, request.Id)
		if err != nil {
			return err
		}
		out = mapTemplateAccess(a)
		return nil
	})
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return genapi.GetUserTemplateAccess404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		}
		return nil, fmt.Errorf("handler get template access: %w", err)
	}
	return genapi.GetUserTemplateAccess200JSONResponse(out), nil
}

// requireTenantUser: o usuário alvo precisa ter membership no tenant ativo
// (a RLS de users já esconde os demais); sem vazar existência → ErrNotFound.
func requireTenantUser(ctx context.Context, q *dbgen.Queries, tenantID, userID uuid.UUID) error {
	if _, err := q.GetUser(ctx, userID); errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	} else if err != nil {
		return fmt.Errorf("template access: usuário: %w", err)
	}
	ms, err := q.ListMembershipsByUserIDs(ctx, []uuid.UUID{userID})
	if err != nil {
		return fmt.Errorf("template access: memberships: %w", err)
	}
	for _, m := range ms {
		if m.TenantID != nil && *m.TenantID == tenantID {
			return nil
		}
	}
	return ErrNotFound
}

// SetUserTemplateAccess — PUT /users/{id}/template-access (admin).
func (h *API) SetUserTemplateAccess(ctx context.Context, request genapi.SetUserTemplateAccessRequestObject) (genapi.SetUserTemplateAccessResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.SetUserTemplateAccess401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.SetUserTemplateAccess403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	bad := func(err error) (genapi.SetUserTemplateAccessResponseObject, error) {
		return genapi.SetUserTemplateAccessdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 400, Body: problemOf(err)}, nil
	}
	if request.Body == nil {
		return bad(fieldErr("body", "corpo ausente"))
	}
	var inIDs []uuid.UUID
	if request.Body.TemplateIds != nil {
		inIDs = *request.Body.TemplateIds
	}
	mode, ids, verr := normalizeTemplateAccess(request.Body.Mode, inIDs)
	if verr != nil {
		return bad(verr)
	}
	var out genapi.UserTemplateAccess
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		if err := requireTenantUser(ctx, q, p.ActiveTenantID, request.Id); err != nil {
			return err
		}
		if mode == accessSelected && len(ids) > 0 {
			n, err := q.CountTemplatesByIDs(ctx, dbgen.CountTemplatesByIDsParams{TenantID: p.ActiveTenantID, Ids: ids})
			if err != nil {
				return fmt.Errorf("template access: validar templates: %w", err)
			}
			if int(n) != len(ids) {
				return fieldErr("template_ids", "há templates que não pertencem ao tenant")
			}
		}
		a, err := q.UpsertUserTemplateAccess(ctx, dbgen.UpsertUserTemplateAccessParams{
			TenantID: p.ActiveTenantID, UserID: request.Id, Mode: mode, TemplateIds: ids})
		if err != nil {
			return fmt.Errorf("template access: gravar: %w", err)
		}
		out = mapTemplateAccess(&a)
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.user_template_access", "user", request.Id,
			map[string]any{"mode": mode, "template_ids": ids}, remoteIP(ctx))
	})
	if err != nil {
		var ve *ValidationError
		switch {
		case errors.Is(err, ErrNotFound):
			return genapi.SetUserTemplateAccess404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		case errors.As(err, &ve):
			return bad(err)
		}
		return nil, fmt.Errorf("handler set template access: %w", err)
	}
	return genapi.SetUserTemplateAccess200JSONResponse(out), nil
}
