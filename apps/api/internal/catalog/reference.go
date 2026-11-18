package catalog

// GET /sync/reference?since= — delta de referência para o app offline
// (Parte 8.4): units, vehicles, templates (+ versões published e superseded
// há < 30 dias) e nc_categories com updated_at > since; sem since = carga
// inicial completa. cursor = max(updated_at) do delta para a próxima chamada.

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

// SyncReference — qualquer papel autenticado no tenant.
func (h *API) SyncReference(ctx context.Context, request genapi.SyncReferenceRequestObject) (genapi.SyncReferenceResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.SyncReference401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	var since pgtype.Timestamptz
	if request.Params.Since != nil && *request.Params.Since != "" {
		t, err := time.Parse(time.RFC3339Nano, *request.Params.Since)
		if err != nil {
			return genapi.SyncReferencedefaultApplicationProblemPlusJSONResponse{
				StatusCode: 400, Body: problemOf(fieldErr("since", "cursor inválido (RFC3339 esperado)"))}, nil
		}
		since = pgtype.Timestamptz{Time: t.UTC(), Valid: true}
	}

	out := genapi.ReferenceDelta{
		NcCategories: []genapi.NCCategory{},
		Templates:    []genapi.ReferenceTemplate{},
		Units:        []genapi.Unit{},
		Vehicles:     []genapi.Vehicle{},
	}
	maxTS := since // fallback: o próprio since (delta vazio não anda o cursor)
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		track := func(ts pgtype.Timestamptz) {
			if ts.Valid && (!maxTS.Valid || ts.Time.After(maxTS.Time)) {
				maxTS = ts
			}
		}
		units, err := q.ListUnitsChanged(ctx, dbgen.ListUnitsChangedParams{TenantID: p.ActiveTenantID, Since: since})
		if err != nil {
			return fmt.Errorf("reference: units: %w", err)
		}
		for _, u := range units {
			out.Units = append(out.Units, mapUnit(u))
			track(u.UpdatedAt)
		}
		vehicles, err := q.ListVehiclesChanged(ctx, dbgen.ListVehiclesChangedParams{TenantID: p.ActiveTenantID, Since: since})
		if err != nil {
			return fmt.Errorf("reference: vehicles: %w", err)
		}
		for _, v := range vehicles {
			out.Vehicles = append(out.Vehicles, mapVehicle(v))
			track(v.UpdatedAt)
		}
		// Acesso a formulários (só inspector/driver sem papel administrativo).
		// Se o acesso mudou depois do cursor do app, a lista de templates é
		// reenviada por inteiro (since ignorado): os visíveis vêm completos
		// (inclusive os que entraram sem terem mudado) e os ocultos vêm como
		// archived sem versões — o app já descarta archived. O updated_at do
		// registro entra no cursor, então a sincronização seguinte volta ao delta.
		var access *dbgen.UserTemplateAccess
		accessChanged := false
		tplSince := since
		if accessRestricted(p) {
			access, err = loadTemplateAccess(ctx, q, p.ActiveTenantID, p.UserID)
			if err != nil {
				return fmt.Errorf("reference: acesso: %w", err)
			}
			if access != nil && since.Valid && access.UpdatedAt.Valid && access.UpdatedAt.Time.After(since.Time) {
				accessChanged = true
				tplSince = pgtype.Timestamptz{}
				track(access.UpdatedAt)
			}
		}
		allTemplates, err := q.ListTemplatesChanged(ctx, dbgen.ListTemplatesChangedParams{TenantID: p.ActiveTenantID, Since: tplSince})
		if err != nil {
			return fmt.Errorf("reference: templates: %w", err)
		}
		var templates []dbgen.ChecklistTemplate
		hidden := map[uuid.UUID]bool{}
		for _, t := range allTemplates {
			if templateVisible(access, t.ID) {
				templates = append(templates, t)
			} else if accessChanged {
				hidden[t.ID] = true
				templates = append(templates, t)
			}
		}
		cats, err := q.ListNCCategoriesChanged(ctx, dbgen.ListNCCategoriesChangedParams{TenantID: p.ActiveTenantID, Since: since})
		if err != nil {
			return fmt.Errorf("reference: nc categories: %w", err)
		}
		for _, c := range cats {
			out.NcCategories = append(out.NcCategories, mapNCCategory(c))
			track(c.UpdatedAt)
		}
		// versões de referência dos templates do delta (published + superseded < 30 d)
		var templateIDs []uuid.UUID
		for _, t := range templates {
			if !hidden[t.ID] {
				templateIDs = append(templateIDs, t.ID)
			}
		}
		versions := map[uuid.UUID][]genapi.TemplateVersion{}
		if len(templateIDs) > 0 {
			vrows, err := q.ListReferenceVersions(ctx, templateIDs)
			if err != nil {
				return fmt.Errorf("reference: versions: %w", err)
			}
			for _, v := range vrows {
				versions[v.TemplateID] = append(versions[v.TemplateID], mapTemplateVersion(v))
				track(v.UpdatedAt)
			}
		}
		for _, t := range templates {
			vs := versions[t.ID]
			if vs == nil {
				vs = []genapi.TemplateVersion{}
			}
			mt := mapTemplate(t)
			if hidden[t.ID] {
				mt.Status = genapi.TemplateStatusArchived
			}
			out.Templates = append(out.Templates, genapi.ReferenceTemplate{Template: mt, Versions: vs})
			track(t.UpdatedAt)
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("handler sync reference: %w", err)
	}
	cursor := maxTS
	if !cursor.Valid {
		cursor = pgtype.Timestamptz{Time: time.Now().UTC(), Valid: true} // carga inicial vazia
	}
	out.Cursor = cursor.Time.UTC().Format(time.RFC3339Nano)
	out.Access = h.svc.accessProjection(ctx, p.ActiveTenantID)
	return genapi.SyncReference200JSONResponse(out), nil
}
