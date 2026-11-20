package checklist

// checklists.go — GET /checklists (keyset por (completed_at,id) desc) e
// GET /checklists/{id} (detalhe com veículos, itens, fotos e NCs; fotos e
// assinatura com URLs assinadas de leitura de 15 min — Parte 6.3).
// Leitura: papéis de tenant veem tudo; manager/viewer unit-scoped filtram
// pelas unidades do escopo; inspector/driver (sem papel mais amplo) veem
// apenas os próprios checklists (read_own) — detalhe fora do escopo → 404.

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

// ListChecklists — handler strict.
func (h *API) ListChecklists(ctx context.Context, request genapi.ListChecklistsRequestObject) (genapi.ListChecklistsResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ListChecklists401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	page, err := h.svc.ListChecklists(ctx, p, request.Params)
	if err != nil {
		var vErr *ValidationError
		if errors.As(err, &vErr) {
			return genapi.ListChecklistsdefaultApplicationProblemPlusJSONResponse{
				StatusCode: 400, Body: problemOf(vErr)}, nil
		}
		return nil, fmt.Errorf("handler list checklists: %w", err)
	}
	return genapi.ListChecklists200JSONResponse(*page), nil
}

// ListChecklists executa a consulta enriquecida com os filtros da Parte 3.4.
func (s *Service) ListChecklists(ctx context.Context, p httpx.Principal, params genapi.ListChecklistsParams) (*genapi.ChecklistPage, error) {
	limit := pageLimit(params.Limit)
	cursorTS, cursorID, err := decodeCursor(params.Cursor)
	if err != nil {
		return nil, err
	}
	filter, err := parseAnswerFilter(params.ItemCode, params.AnswerContains, params.AnswerNotContains)
	if err != nil {
		return nil, err
	}
	origin, err := ParseOriginFilter(params.Origin)
	if err != nil {
		return nil, err
	}
	args := dbgen.ListChecklistsParams{
		TenantID:   p.ActiveTenantID,
		UnitID:     params.UnitId,
		Result:     pgtype.Text{},
		FromTs:     pgTSOpt(params.From),
		ToTs:       pgTSOpt(params.To),
		VehicleID:  params.VehicleId,
		TemplateID: params.TemplateId,
		Origin:     origin,
		CursorTs:   cursorTS,
		CursorID:   cursorID,
		Lim:        int32(limit),
	}
	if params.Attention != nil && *params.Attention {
		args.Attention = pgtype.Bool{Bool: true, Valid: true}
	}
	if filter.itemCode != "" {
		args.FilterItemCode = pgtype.Text{String: filter.itemCode, Valid: true}
	}
	if params.Result != nil {
		args.Result = pgtype.Text{String: string(*params.Result), Valid: true}
	}
	if isFieldRole(p) {
		// read_own: inspetor/motorista só vê os próprios checklists
		self := p.UserID
		args.InspectorUserID = &self
	} else {
		args.InspectorUserID = params.InspectorUserId
		args.ScopeUnitIds = scopeUnitIDs(p)
		if args.ScopeUnitIds != nil && len(args.ScopeUnitIds) == 0 {
			return &genapi.ChecklistPage{Items: []genapi.ChecklistSummary{}}, nil
		}
	}

	page := &genapi.ChecklistPage{Items: []genapi.ChecklistSummary{}}
	err = s.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		if filter.byAnswer() {
			// pós-filtragem em Go por causa dos rótulos do schema (ver answer_filter.go)
			return s.listByAnswer(ctx, q, args, filter, limit, page)
		}
		rows, err := q.ListChecklists(ctx, args)
		if err != nil {
			return fmt.Errorf("checklists: listar: %w", err)
		}
		for _, r := range rows {
			page.Items = append(page.Items, mapChecklistSummary(r))
		}
		if len(rows) == limit {
			next := encodeCursor(rows[len(rows)-1].CompletedAt.Time, rows[len(rows)-1].ID)
			page.NextCursor = &next
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return page, nil
}

// GetChecklist — handler strict.
func (h *API) GetChecklist(ctx context.Context, request genapi.GetChecklistRequestObject) (genapi.GetChecklistResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.GetChecklist401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	detail, err := h.svc.GetChecklist(ctx, p, request.Id)
	if err != nil {
		switch {
		case errors.Is(err, ErrNotFound):
			return genapi.GetChecklistdefaultApplicationProblemPlusJSONResponse{
				StatusCode: 404, Body: problemOf(ErrNotFound)}, nil
		}
		return nil, fmt.Errorf("handler get checklist: %w", err)
	}
	return genapi.GetChecklist200JSONResponse(*detail), nil
}

// GetChecklist monta o detalhe completo; URLs de foto/assinatura são
// assinadas na hora (15 min).
func (s *Service) GetChecklist(ctx context.Context, p httpx.Principal, id uuid.UUID) (*genapi.ChecklistDetail, error) {
	var detail *genapi.ChecklistDetail
	err := s.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		row, err := q.GetChecklistByID(ctx, id)
		if isNoRows(err) {
			return ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("checklist: ler: %w", err)
		}
		// authz de leitura: field role só o próprio; unit-scoped só a unidade
		if isFieldRole(p) {
			if row.InspectorUserID == nil || *row.InspectorUserID != p.UserID {
				return ErrNotFound
			}
		} else if !inUnitScope(p, row.UnitID) {
			return ErrNotFound
		}

		detail = &genapi.ChecklistDetail{
			Items:           []genapi.ChecklistItem{},
			Vehicles:        []genapi.ChecklistVehicle{},
			Photos:          []genapi.ChecklistPhoto{},
			Nonconformities: []genapi.Nonconformity{},
		}
		c := &detail.Checklist
		c.Id = row.ID
		c.Result = genapi.ChecklistResult(row.Result)
		c.StartedAt = row.StartedAt.Time
		c.CompletedAt = row.CompletedAt.Time
		c.SubmittedAt = timePtr(row.SubmittedAt)
		c.TenantId = &row.TenantID
		c.UnitId = row.UnitID
		c.TemplateVersionId = &row.TemplateVersionID
		c.InspectorUserId = row.InspectorUserID
		c.OdometerKm = intPtr(row.OdometerKm)
		c.DaysSincePrev = intPtr(row.DaysSincePrev)
		hashHex := hex.EncodeToString(row.PayloadHash)
		c.PayloadHash = &hashHex
		if row.GeoStartLat.Valid && row.GeoStartLng.Valid {
			c.GeoStart = &genapi.GeoPoint{Lat: row.GeoStartLat.Float64, Lng: row.GeoStartLng.Float64}
		}
		if row.GeoEndLat.Valid && row.GeoEndLng.Valid {
			c.GeoEnd = &genapi.GeoPoint{Lat: row.GeoEndLat.Float64, Lng: row.GeoEndLng.Float64}
		}
		if row.SignatureKey.Valid {
			c.SignatureUrl = s.objectURL(ctx, row.SignatureKey.String)
		}
		if row.UnitID != nil {
			if unit, err := q.GetUnit(ctx, *row.UnitID); err == nil {
				name := unit.Name
				c.UnitName = &name
			}
		}
		if row.InspectorUserID != nil {
			if u, err := q.GetUser(ctx, *row.InspectorUserID); err == nil {
				name := u.Name
				c.InspectorName = &name
			}
		}
		origin, responder := linkOrigin(row.Metadata)
		c.Origin = &origin
		if responder != "" {
			// resposta por link: sem vistoriador; quem respondeu vai em responder_name
			c.ResponderName = &responder
		}

		vehicles, err := q.ListChecklistVehiclesEnriched(ctx, dbgen.ListChecklistVehiclesEnrichedParams{
			ChecklistID: row.ID, CompletedAt: row.CompletedAt})
		if err != nil {
			return fmt.Errorf("checklist: veículos: %w", err)
		}
		for _, v := range vehicles {
			cv := genapi.ChecklistVehicle{
				VehicleId: v.VehicleID, Role: genapi.VehicleRole(v.Role),
				Plate: textPtr(pgtype.Text{String: v.Plate, Valid: true}),
			}
			if v.FleetNumber.Valid {
				cv.FleetNumber = &v.FleetNumber.String
			}
			detail.Vehicles = append(detail.Vehicles, cv)
			if v.Role == "primary" {
				plate := v.Plate
				c.VehiclePlate = &plate
			}
		}

		items, err := q.ListChecklistItems(ctx, dbgen.ListChecklistItemsParams{
			ChecklistID: row.ID, CompletedAt: row.CompletedAt})
		if err != nil {
			return fmt.Errorf("checklist: itens: %w", err)
		}
		itemIdx := map[string]int{}
		for _, it := range items {
			ci := genapi.ChecklistItem{
				SectionCode: it.SectionCode, ItemCode: it.ItemCode,
				Answer:      genapi.Answer(it.Answer),
				ValueNumber: float32Ptr(it.ValueNumber), ValueText: textPtr(it.ValueText),
			}
			if it.Severity.Valid {
				sev := genapi.Severity(it.Severity.String)
				ci.Severity = &sev
			}
			if len(it.ValueOptions) > 0 {
				opts := append([]string(nil), it.ValueOptions...)
				ci.ValueOptions = &opts
			}
			if len(it.ValueJson) > 0 {
				var obj map[string]interface{}
				if err := json.Unmarshal(it.ValueJson, &obj); err == nil {
					ci.ValueJson = &obj
				}
			}
			// Cofre LGPD: valor sigiloso sai mascarado; nunca o claro (só via reveal).
			if it.Confidential {
				confidential := true
				masked := true
				ci.Confidential = &confidential
				ci.Masked = &masked
				ci.ValueText = nil
				ci.ValueNumber = nil
				ci.ValueOptions = nil
				ci.ValueJson = nil
				if it.Classification.Valid {
					cls := genapi.LgpdClassification(it.Classification.String)
					ci.Classification = &cls
				}
				if len(it.ValueSha256) == 32 {
					sha := hex.EncodeToString(it.ValueSha256)
					ci.ValueSha256 = &sha
				}
			}
			itemIdx[it.ItemCode] = len(detail.Items)
			detail.Items = append(detail.Items, ci)
		}

		photos, err := q.ListChecklistPhotos(ctx, row.ID)
		if err != nil {
			return fmt.Errorf("checklist: fotos: %w", err)
		}
		for _, ph := range photos {
			mapped := mapChecklistPhoto(ph, s.objectURL(ctx, ph.ObjectKey))
			detail.Photos = append(detail.Photos, mapped)
			// espelha a foto no item correspondente (detail aninhado da 3.4)
			if ph.ItemCode.Valid {
				if idx, ok := itemIdx[ph.ItemCode.String]; ok {
					itemPhotos := detail.Items[idx].Photos
					if itemPhotos == nil {
						itemPhotos = &[]genapi.ChecklistPhoto{}
					}
					*itemPhotos = append(*itemPhotos, mapped)
					detail.Items[idx].Photos = itemPhotos
				}
			}
		}

		// campos de cabeçalho (metadata.header_values) e schema da versão
		if len(row.Metadata) > 0 {
			var meta struct {
				HeaderValues map[string]string `json:"header_values"`
			}
			if err := json.Unmarshal(row.Metadata, &meta); err == nil && len(meta.HeaderValues) > 0 {
				c.HeaderValues = &meta.HeaderValues
			}
		}
		var schemaLabelsForVault *schemaLabels
		if version, verr := q.GetTemplateVersionByID(ctx, row.TemplateVersionID); verr == nil {
			var schema genapi.TemplateSchema
			if json.Unmarshal(version.Schema, &schema) == nil {
				detail.TemplateSchema = &schema
			}
			schemaLabelsForVault = newSchemaLabels(version.Schema)
		}
		// foto e assinatura de questão sigilosa seguem a regra do texto: não saem no detalhe nem no PDF
		hideConfidentialMedia(detail, schemaLabelsForVault)
		soCodes, err := q.ListServiceOrderCodesByChecklist(ctx, dbgen.ListServiceOrderCodesByChecklistParams{
			TenantID: row.TenantID, ChecklistID: &row.ID})
		if err != nil {
			return fmt.Errorf("checklist: O.S. automáticas: %w", err)
		}
		if len(soCodes) > 0 {
			c.ServiceOrderCodes = &soCodes
		}

		ncs, err := q.ListNonconformitiesByChecklist(ctx, dbgen.ListNonconformitiesByChecklistParams{
			TenantID: p.ActiveTenantID, ChecklistID: row.ID})
		if err != nil {
			return fmt.Errorf("checklist: NCs: %w", err)
		}
		for _, n := range ncs {
			detail.Nonconformities = append(detail.Nonconformities, mapNC(ncFromChecklist(n)))
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return detail, nil
}

// Origens de um checklist (campo origin da API).
const (
	OriginApp  = "app"
	OriginLink = "link"
)

// ParseOriginFilter valida o filtro origin de GET /checklists. Ausente ou vazio = todos.
func ParseOriginFilter(raw *string) (pgtype.Text, error) {
	if raw == nil || *raw == "" {
		return pgtype.Text{}, nil
	}
	switch *raw {
	case OriginApp, OriginLink:
		return pgtype.Text{String: *raw, Valid: true}, nil
	}
	return pgtype.Text{}, fieldErr("origin", `origin inválido: use "app" ou "link"`)
}

// linkOrigin devolve a origem do checklist e, para o de link, o nome de quem respondeu
// (metadata.origin e metadata.link.responder.name). Todo checklist sem a marca é "app".
func linkOrigin(metadata []byte) (origin, responder string) {
	if len(metadata) == 0 {
		return OriginApp, ""
	}
	var meta struct {
		Origin string `json:"origin"`
		Link   struct {
			Responder struct {
				Name string `json:"name"`
			} `json:"responder"`
		} `json:"link"`
	}
	if err := json.Unmarshal(metadata, &meta); err != nil || meta.Origin != OriginLink {
		return OriginApp, ""
	}
	return OriginLink, meta.Link.Responder.Name
}

// inspectorLabel é o nome exibido em PDF e exportações: o vistoriador ou, no checklist de
// link, quem respondeu seguido de " (por link)". Nunca fica vazio quando há um nome.
func inspectorLabel(inspector, responder *string) *string {
	if inspector != nil && *inspector != "" {
		return inspector
	}
	if responder != nil && *responder != "" {
		label := *responder + " (por link)"
		return &label
	}
	return inspector
}
