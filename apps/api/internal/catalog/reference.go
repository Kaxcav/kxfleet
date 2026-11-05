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
		templates, err := q.ListTemplatesChanged(ctx, dbgen.ListTemplatesChangedParams{TenantID: p.ActiveTenantID, Since: since})
		if err != nil {
			return fmt.Errorf("reference: templates: %w", err)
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
			templateIDs = append(templateIDs, t.ID)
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
			out.Templates = append(out.Templates, genapi.ReferenceTemplate{Template: mapTemplate(t), Versions: vs})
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
	return genapi.SyncReference200JSONResponse(out), nil
}
