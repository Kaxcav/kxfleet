package catalog

// Units — GET/POST /units e PATCH /units/{id} (Parte 6.2: leitura para
// admin/manager/viewer; escrita só admin).

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

// ListUnits — GET /units com paginação keyset por id; escopo unit[] filtra.
func (h *API) ListUnits(ctx context.Context, request genapi.ListUnitsRequestObject) (genapi.ListUnitsResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ListUnits401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	cursor, err := parseCursor(request.Params.Cursor)
	if err != nil {
		return genapi.ListUnitsdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 400, Body: problemOf(err)}, nil
	}
	limit := pageLimit(request.Params.Limit)
	scoped := scopeUnitIDs(p)
	page := genapi.UnitPage{Items: []genapi.Unit{}}
	if scoped != nil && len(scoped) == 0 {
		return genapi.ListUnits200JSONResponse(page), nil // unit-scoped sem unidades
	}
	err = h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		rows, err := q.ListUnits(ctx, dbgen.ListUnitsParams{
			TenantID: p.ActiveTenantID,
			Cursor:   cursor,
			ScopeIds: scoped,
			Lim:      int32(limit),
		})
		if err != nil {
			return fmt.Errorf("units: listar: %w", err)
		}
		for _, u := range rows {
			page.Items = append(page.Items, mapUnit(u))
		}
		if len(rows) == limit {
			next := rows[len(rows)-1].ID.String()
			page.NextCursor = &next
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("handler list units: %w", err)
	}
	return genapi.ListUnits200JSONResponse(page), nil
}

// CreateUnit — POST /units (admin); code único por tenant → 409.
func (h *API) CreateUnit(ctx context.Context, request genapi.CreateUnitRequestObject) (genapi.CreateUnitResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.CreateUnit401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.CreateUnit403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if request.Body == nil {
		return genapi.CreateUnit400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo ausente")))}, nil
	}
	in := request.Body
	code := strings.TrimSpace(in.Code)
	if code == "" {
		return genapi.CreateUnit400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("code", "Informe o código da filial.")))}, nil
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return genapi.CreateUnit400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("name", "Informe o nome da filial.")))}, nil
	}
	var address pgtype.Text
	if in.Address != nil {
		normalized, err := NormalizeUnitAddress(*in.Address)
		if err != nil {
			return genapi.CreateUnit400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
					problemOf(err))}, nil
		}
		address = pgTextVal(normalized)
	}
	var unit dbgen.Unit
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		u, err := q.CreateUnit(ctx, dbgen.CreateUnitParams{
			TenantID: p.ActiveTenantID,
			Code:     code,
			Name:     name,
			Address:  address,
			Lat:      pgFloat(in.Lat),
			Lng:      pgFloat(in.Lng),
			Column7:  timezoneOrNil(in.Timezone),
		})
		if err != nil {
			if isUniqueViolation(err) {
				return ErrConflict
			}
			return fmt.Errorf("units: criar: %w", err)
		}
		unit = u
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.unit_create", "unit", u.ID,
			map[string]any{"code": u.Code, "name": u.Name}, remoteIP(ctx))
	})
	if err != nil {
		if errors.Is(err, ErrConflict) {
			return genapi.CreateUnit409ApplicationProblemPlusJSONResponse{
				ConflictApplicationProblemPlusJSONResponse: genapi.ConflictApplicationProblemPlusJSONResponse(
					problemOf(ErrConflict))}, nil
		}
		return nil, fmt.Errorf("handler create unit: %w", err)
	}
	return genapi.CreateUnit201JSONResponse(mapUnit(unit)), nil
}

// UpdateUnit — PATCH /units/{id} (admin). Fora do escopo/tenant → 404 (RLS).
func (h *API) UpdateUnit(ctx context.Context, request genapi.UpdateUnitRequestObject) (genapi.UpdateUnitResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.UpdateUnit401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.UpdateUnit403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if request.Body == nil {
		return genapi.UpdateUnit400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo ausente")))}, nil
	}
	in := request.Body
	params := dbgen.UpdateUnitParams{ID: request.Id}
	if in.Code != nil {
		code := strings.TrimSpace(*in.Code)
		if code == "" {
			return genapi.UpdateUnit400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
					problemOf(fieldErr("code", "Informe o código da filial.")))}, nil
		}
		params.Code = pgTextVal(code)
	}
	if in.Name != nil {
		name := strings.TrimSpace(*in.Name)
		if name == "" {
			return genapi.UpdateUnit400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
					problemOf(fieldErr("name", "Informe o nome da filial.")))}, nil
		}
		params.Name = pgTextVal(name)
	}
	if in.Address != nil {
		normalized, err := NormalizeUnitAddress(*in.Address)
		if err != nil {
			return genapi.UpdateUnit400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
					problemOf(err))}, nil
		}
		params.Address = pgTextVal(normalized)
	}
	if in.Lat != nil {
		params.Lat = pgtype.Float8{Float64: *in.Lat, Valid: true}
	}
	if in.Lng != nil {
		params.Lng = pgtype.Float8{Float64: *in.Lng, Valid: true}
	}
	if in.Timezone != nil {
		params.Timezone = pgTextVal(strings.TrimSpace(*in.Timezone))
	}

	var unit dbgen.Unit
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		u, err := q.UpdateUnit(ctx, params)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			if isUniqueViolation(err) {
				return ErrConflict
			}
			return fmt.Errorf("units: atualizar: %w", err)
		}
		unit = u
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.unit_update", "unit", u.ID,
			map[string]any{"fields": unitPatchFields(in)}, remoteIP(ctx))
	})
	if err != nil {
		switch {
		case errors.Is(err, ErrNotFound):
			return genapi.UpdateUnit404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		case errors.Is(err, ErrConflict):
			return genapi.UpdateUnitdefaultApplicationProblemPlusJSONResponse{
				StatusCode: 409, Body: problemOf(ErrConflict)}, nil
		}
		return nil, fmt.Errorf("handler update unit: %w", err)
	}
	return genapi.UpdateUnit200JSONResponse(mapUnit(unit)), nil
}

func unitPatchFields(in *genapi.UnitPatch) []string {
	var out []string
	if in.Code != nil {
		out = append(out, "code")
	}
	if in.Name != nil {
		out = append(out, "name")
	}
	if in.Address != nil {
		out = append(out, "address")
	}
	if in.Lat != nil || in.Lng != nil {
		out = append(out, "lat_lng")
	}
	if in.Timezone != nil {
		out = append(out, "timezone")
	}
	return out
}

// timezoneOrNil devolve nil para o default do banco (America/Sao_Paulo).
func timezoneOrNil(tz *string) any {
	if tz == nil || strings.TrimSpace(*tz) == "" {
		return nil
	}
	return strings.TrimSpace(*tz)
}
