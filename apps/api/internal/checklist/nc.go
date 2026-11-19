package checklist

// nc.go — GET /nonconformities (keyset por (created_at,id) desc, enriched),
// GET /nonconformities/{id}, PATCH /nonconformities/{id} (resolved|dismissed
// com guarda de transição, evento e auditoria) e
// POST /nonconformities/{id}/work-order (cria a O.S. em service_orders, NC → in_progress,
// work_order.created + auditoria — tudo na mesma tx).
// Leitura de NC exige nc:read (manager/viewer/tenant_admin/partner_admin —
// inspector/driver recebem 403, Parte 6.2); mutações são manager/tenant_admin.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/events"
	"kxfleet/api/internal/platform/httpx"
)

// ListNonconformities — handler strict.
func (h *API) ListNonconformities(ctx context.Context, request genapi.ListNonconformitiesRequestObject) (genapi.ListNonconformitiesResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ListNonconformities401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !canReadNC(p) {
		return genapi.ListNonconformitiesdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 403, Body: problemOf(ErrForbidden)}, nil
	}
	page, err := h.svc.ListNonconformities(ctx, p, request.Params)
	if err != nil {
		var vErr *ValidationError
		if errors.As(err, &vErr) {
			return genapi.ListNonconformitiesdefaultApplicationProblemPlusJSONResponse{
				StatusCode: 400, Body: problemOf(vErr)}, nil
		}
		return nil, fmt.Errorf("handler list nonconformities: %w", err)
	}
	return genapi.ListNonconformities200JSONResponse(*page), nil
}

// ListNonconformities executa a consulta enriquecida com escopo de unidade.
func (s *Service) ListNonconformities(ctx context.Context, p httpx.Principal, params genapi.ListNonconformitiesParams) (*genapi.NonconformityPage, error) {
	limit := pageLimit(params.Limit)
	cursorTS, cursorID, err := decodeCursor(params.Cursor)
	if err != nil {
		return nil, err
	}
	args := dbgen.ListNonconformitiesParams{
		TenantID:     p.ActiveTenantID,
		VehicleID:    params.VehicleId,
		UnitID:       params.UnitId,
		NcCategoryID: params.NcCategoryId,
		ScopeUnitIds: scopeUnitIDs(p),
		CursorTs:     cursorTS,
		CursorID:     cursorID,
		Lim:          int32(limit),
	}
	if params.Status != nil {
		args.Status = pgtype.Text{String: string(*params.Status), Valid: true}
	}
	if params.Severity != nil {
		args.Severity = pgtype.Text{String: string(*params.Severity), Valid: true}
	}
	if params.From != nil {
		args.FromTs = pgtype.Timestamptz{Time: params.From.UTC(), Valid: true}
	}
	if params.To != nil {
		args.ToTs = pgtype.Timestamptz{Time: params.To.UTC(), Valid: true}
	}
	if args.ScopeUnitIds != nil && len(args.ScopeUnitIds) == 0 {
		return &genapi.NonconformityPage{Items: []genapi.Nonconformity{}}, nil
	}

	page := &genapi.NonconformityPage{Items: []genapi.Nonconformity{}}
	err = s.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
		rows, err := q.ListNonconformities(ctx, args)
		if err != nil {
			return fmt.Errorf("nonconformities: listar: %w", err)
		}
		for _, r := range rows {
			page.Items = append(page.Items, mapNC(ncFromList(r)))
		}
		if err := enrichNCItemLabels(ctx, tx, page.Items); err != nil {
			return err
		}
		if len(rows) == limit {
			next := encodeCursor(rows[len(rows)-1].CreatedAt.Time, rows[len(rows)-1].ID)
			page.NextCursor = &next
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return page, nil
}

// GetNonconformity — handler strict.
func (h *API) GetNonconformity(ctx context.Context, request genapi.GetNonconformityRequestObject) (genapi.GetNonconformityResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.GetNonconformity401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !canReadNC(p) {
		return genapi.GetNonconformitydefaultApplicationProblemPlusJSONResponse{
			StatusCode: 403, Body: problemOf(ErrForbidden)}, nil
	}
	var out *genapi.Nonconformity
	err := h.svc.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
		row, err := q.GetNonconformity(ctx, request.Id)
		if isNoRows(err) {
			return ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("nonconformity: ler: %w", err)
		}
		if !inUnitScope(p, row.UnitID) {
			return ErrNotFound
		}
		items := []genapi.Nonconformity{mapNC(ncFromGet(row))}
		if err := enrichNCItemLabels(ctx, tx, items); err != nil {
			return err
		}
		out = &items[0]
		return nil
	})
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return genapi.GetNonconformitydefaultApplicationProblemPlusJSONResponse{
				StatusCode: 404, Body: problemOf(ErrNotFound)}, nil
		}
		return nil, fmt.Errorf("handler get nonconformity: %w", err)
	}
	return genapi.GetNonconformity200JSONResponse(*out), nil
}

// validateNCPatchNote exige nota não vazia tanto ao resolver quanto ao descartar uma não conformidade.
func validateNCPatchNote(status genapi.NCPatchStatus, note *string) (string, string) {
	trimmed := ""
	if note != nil {
		trimmed = strings.TrimSpace(*note)
	}
	switch status {
	case genapi.NCPatchStatusResolved:
		if trimmed == "" {
			return "", "Informe como a não conformidade foi resolvida."
		}
	case genapi.NCPatchStatusDismissed:
		if trimmed == "" {
			return "", "Informe o motivo para descartar a não conformidade."
		}
	}
	return trimmed, ""
}

// UpdateNonconformity — PATCH /nonconformities/{id}: resolved|dismissed com
// guarda de transição; emite nonconformity.resolved|.dismissed e audita.
func (h *API) UpdateNonconformity(ctx context.Context, request genapi.UpdateNonconformityRequestObject) (genapi.UpdateNonconformityResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.UpdateNonconformity401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !canManageNC(p) {
		return genapi.UpdateNonconformity403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if request.Body == nil {
		return genapi.UpdateNonconformity400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo obrigatório")))}, nil
	}
	newStatus := string(request.Body.Status)
	cleanNote, noteErr := validateNCPatchNote(request.Body.Status, request.Body.Note)
	if noteErr != "" {
		prob := problemOf(fieldErr("note", noteErr))
		prob.Detail = &noteErr
		return genapi.UpdateNonconformity400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(prob)}, nil
	}
	var notePtr *string
	if cleanNote != "" {
		notePtr = &cleanNote
	}

	var updated dbgen.Nonconformity
	err := h.svc.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
		cur, err := q.GetNonconformity(ctx, request.Id)
		if isNoRows(err) {
			return ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("nonconformity: ler: %w", err)
		}
		if !inUnitScope(p, cur.UnitID) {
			return ErrForbidden
		}
		updated, err = q.UpdateNonconformityStatus(ctx, dbgen.UpdateNonconformityStatusParams{
			ID: request.Id, Status: newStatus,
			Note: pgText(notePtr), ResolvedBy: &p.UserID,
		})
		if isNoRows(err) {
			return ErrConflict // transição inválida (guarda SQL)
		}
		if err != nil {
			return fmt.Errorf("nonconformity: atualizar: %w", err)
		}
		eventType := "nonconformity.resolved"
		if newStatus == string(genapi.NCPatchStatusDismissed) {
			eventType = "nonconformity.dismissed"
		}
		if err := events.Emit(ctx, tx, events.Event{
			TenantID: p.ActiveTenantID, Type: eventType,
			AggregateType: "nonconformity", AggregateID: updated.ID,
			Payload: map[string]any{
				"vehicle_id": updated.VehicleID.String(), "unit_id": updated.UnitID,
				"nc_category_id": updated.NcCategoryID, "severity": updated.Severity,
				"by": p.UserID.String()},
			ActorUserID: &p.UserID,
		}); err != nil {
			return err
		}
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "checklist.nc_update",
			"nonconformity", updated.ID,
			map[string]any{"status": newStatus, "note": notePtr}, remoteIP(ctx))
	})
	if err != nil {
		switch {
		case errors.Is(err, ErrNotFound):
			return genapi.UpdateNonconformity404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		case errors.Is(err, ErrForbidden):
			return genapi.UpdateNonconformity403ApplicationProblemPlusJSONResponse{
				ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
					problemOf(ErrForbidden))}, nil
		case errors.Is(err, ErrConflict):
			return genapi.UpdateNonconformity409ApplicationProblemPlusJSONResponse(problemOf(ErrConflict)), nil
		}
		return nil, fmt.Errorf("handler update nonconformity: %w", err)
	}

	// resposta enriquecida (placa/unidade/categoria/enunciado) numa nova leitura
	var out *genapi.Nonconformity
	err = h.svc.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
		row, err := q.GetNonconformity(ctx, updated.ID)
		if err != nil {
			return err
		}
		items := []genapi.Nonconformity{mapNC(ncFromGet(row))}
		if err := enrichNCItemLabels(ctx, tx, items); err != nil {
			return err
		}
		out = &items[0]
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("handler update nonconformity: reler %s: %w", updated.ID, err)
	}
	return genapi.UpdateNonconformity200JSONResponse(*out), nil
}

// CreateWorkOrderFromNC — POST /nonconformities/{id}/work-order: cria a OS (uma linha de
// service_orders, origin internal; a resposta mantém o formato antigo de WorkOrder),
// vincula a NC (open → in_progress; guarda SQL impede dupla OS) e emite
// work_order.created com auditoria — tudo na mesma transação.
func (h *API) CreateWorkOrderFromNC(ctx context.Context, request genapi.CreateWorkOrderFromNCRequestObject) (genapi.CreateWorkOrderFromNCResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.CreateWorkOrderFromNC401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !canManageNC(p) {
		return genapi.CreateWorkOrderFromNC403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if request.Body == nil || request.Body.Title == "" {
		return genapi.CreateWorkOrderFromNC400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("title", "título obrigatório")))}, nil
	}

	var wo dbgen.CreateWorkOrderRow
	alreadyLinked := false
	err := h.svc.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
		nc, err := q.GetNonconformity(ctx, request.Id)
		if isNoRows(err) {
			return ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("work-order: NC: %w", err)
		}
		if !inUnitScope(p, nc.UnitID) {
			return ErrForbidden
		}
		// a NC que já virou O.S. (direta ou por apontamento de checklist) não abre outra;
		// linhas antigas que ficaram "open" sem work_order_id são reconciliadas aqui antes do 409
		if has, err := q.ExistsServiceOrderForNonconformity(ctx, nc.ID); err != nil {
			return fmt.Errorf("work-order: conferir O.S. da NC: %w", err)
		} else if has {
			if nc.Status == "open" && nc.WorkOrderID == nil {
				var existingOrderID uuid.UUID
				lerr := tx.QueryRow(ctx, `
					select coalesce(
						(select so.id from service_orders so where so.nc_id = $1 limit 1),
						(select a.service_order_id from service_order_appointments a where a.nc_id = $1 order by a.created_at, a.id limit 1)
					)`, nc.ID).Scan(&existingOrderID)
				if lerr == nil && existingOrderID != uuid.Nil {
					if _, lerr := q.LinkNonconformityWorkOrder(ctx, dbgen.LinkNonconformityWorkOrderParams{
						ID: nc.ID, WorkOrderID: &existingOrderID,
					}); lerr != nil && !isNoRows(lerr) {
						return fmt.Errorf("work-order: reconciliar NC: %w", lerr)
					}
				}
			}
			alreadyLinked = true
			return nil
		}
		if nc.Status != "open" || nc.WorkOrderID != nil {
			return ErrConflict
		}
		created, err := q.CreateWorkOrder(ctx, dbgen.CreateWorkOrderParams{
			TenantID: p.ActiveTenantID, UnitID: nc.UnitID, VehicleID: nc.VehicleID,
			SourceNcID: &nc.ID, Title: request.Body.Title,
			Note: pgText(request.Body.Note), CreatedBy: &p.UserID,
		})
		if err != nil {
			return fmt.Errorf("work-order: criar: %w", err)
		}
		// guarda: só NC open sem OS; falhar aqui desfaz a OS (mesma tx)
		if _, err := q.LinkNonconformityWorkOrder(ctx, dbgen.LinkNonconformityWorkOrderParams{
			ID: nc.ID, WorkOrderID: &created.ID}); isNoRows(err) {
			return ErrConflict
		} else if err != nil {
			return fmt.Errorf("work-order: vincular NC: %w", err)
		}
		wo = created
		if err := q.InsertServiceOrderHistory(ctx, dbgen.InsertServiceOrderHistoryParams{
			TenantID: p.ActiveTenantID, ServiceOrderID: created.ID, Kind: "created",
			ToValue: pgTxt("open"), Detail: pgTxt("Aberta a partir de uma não conformidade"),
			ActorUserID: &p.UserID}); err != nil {
			return fmt.Errorf("work-order: histórico: %w", err)
		}
		ncItems := []genapi.Nonconformity{{ChecklistId: nc.ChecklistID, ItemCode: nc.ItemCode}}
		if err := enrichNCItemLabels(ctx, tx, ncItems); err != nil {
			return err
		}
		driverReport, err := loadNCDriverReport(ctx, tx, nc.ChecklistID, nc.CompletedAt, nc.ItemCode)
		if err != nil {
			return err
		}
		apptDesc := driverReport
		if apptDesc == "" {
			apptDesc = strings.TrimSpace(nc.Note.String)
		}
		// A não conformidade vira o primeiro apontamento da O.S.: sem isso a O.S. nasce vazia
		// (nada para o mecânico tratar, nada para a oficina orçar). Categoria = a da O.S.
		if _, err := tx.Exec(ctx, `
			insert into service_order_appointments
			  (tenant_id, service_order_id, name, description, category, critical, nc_id, checklist_id, checklist_item_code, created_by)
			select o.tenant_id, o.id, $2, nullif($3, ''), o.category, $4, $5, $6, $7, $8
			  from service_orders o where o.id = $1`,
			created.ID, ncAppointmentLabel(ncItems[0].ItemLabel, nc.ItemCode), apptDesc, nc.Severity == "critical",
			nc.ID, nc.ChecklistID, nc.ItemCode, p.UserID); err != nil {
			return fmt.Errorf("work-order: apontamento da NC: %w", err)
		}
		ops.ApplyRuleToNewOrderTx(ctx, tx, kxdb.Scope{TenantID: p.ActiveTenantID, UserID: p.UserID}, created.ID.String())
		if err := events.Emit(ctx, tx, events.Event{
			TenantID: p.ActiveTenantID, Type: "work_order.created",
			AggregateType: "work_order", AggregateID: created.ID,
			Payload: map[string]any{
				"work_order_id": created.ID.String(), "vehicle_id": created.VehicleID.String(),
				"source_nc_id": nc.ID.String(), "by": p.UserID.String()},
			ActorUserID: &p.UserID,
		}); err != nil {
			return err
		}
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "checklist.work_order_create",
			"work_order", created.ID,
			map[string]any{"source_nc_id": nc.ID.String(), "title": created.Title}, remoteIP(ctx))
	})
	if err == nil && alreadyLinked {
		err = ErrConflict
	}
	if err != nil {
		switch {
		case errors.Is(err, ErrNotFound):
			return genapi.CreateWorkOrderFromNC404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		case errors.Is(err, ErrForbidden):
			return genapi.CreateWorkOrderFromNC403ApplicationProblemPlusJSONResponse{
				ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
					problemOf(ErrForbidden))}, nil
		case errors.Is(err, ErrConflict):
			return genapi.CreateWorkOrderFromNCdefaultApplicationProblemPlusJSONResponse{
				StatusCode: 409, Body: problemOf(ErrConflict)}, nil
		}
		return nil, fmt.Errorf("handler create work order: %w", err)
	}
	return genapi.CreateWorkOrderFromNC201JSONResponse(mapWorkOrder(wo)), nil
}

// ncAppointmentName transforma o código do item reprovado ("freio_vazamento") no nome do
// apontamento ("Freio vazamento"), igual ao que a tela de não conformidades mostra.
func ncAppointmentName(itemCode string) string {
	name := strings.TrimSpace(strings.ReplaceAll(itemCode, "_", " "))
	if name == "" {
		return "Não conformidade"
	}
	r := []rune(name)
	return strings.ToUpper(string(r[0])) + string(r[1:])
}

// loadNCDriverReport lê na resposta da questão do checklist o relato preenchido em "Descreva o problema"
// (itens sigilosos nunca entram na descrição da O.S.).
func loadNCDriverReport(ctx context.Context, tx pgx.Tx, checklistID uuid.UUID, completedAt pgtype.Timestamptz, itemCode string) (string, error) {
	var (
		valueText pgtype.Text
		valueJSON []byte
	)
	err := tx.QueryRow(ctx, `
		select value_text, value_json
		  from checklist_items
		 where checklist_id = $1
		   and ($2::timestamptz is null or completed_at = $2)
		   and item_code = $3
		   and not confidential
		 order by completed_at desc
		 limit 1`, checklistID, completedAt, itemCode).Scan(&valueText, &valueJSON)
	if isNoRows(err) {
		return "", nil
	}
	if err != nil {
		return "", fmt.Errorf("work-order: relato do checklist: %w", err)
	}
	return extractChecklistItemReport(valueText.String, valueJSON), nil
}

// extractChecklistItemReport extrai o relato do motorista de value_text e/ou de value_json (os_appointment).
func extractChecklistItemReport(valueText string, valueJSON []byte) string {
	var parts []string
	if txt := strings.TrimSpace(valueText); txt != "" {
		parts = append(parts, txt)
	}
	if len(valueJSON) > 0 {
		var payload struct {
			Text         *string `json:"text"`
			Description  string  `json:"description"`
			Appointments []struct {
				Label string `json:"label"`
				Ok    *bool  `json:"ok"`
				Note  string `json:"note"`
			} `json:"appointments"`
		}
		if err := json.Unmarshal(valueJSON, &payload); err == nil {
			if payload.Text != nil && len(payload.Appointments) == 0 && strings.TrimSpace(payload.Description) == "" {
				if t := strings.TrimSpace(*payload.Text); t != "" {
					parts = append(parts, t)
				}
			} else {
				for _, ap := range payload.Appointments {
					if ap.Ok != nil && !*ap.Ok {
						if note := strings.TrimSpace(ap.Note); note != "" {
							if lbl := strings.TrimSpace(ap.Label); lbl != "" {
								parts = append(parts, lbl+": "+note)
							} else {
								parts = append(parts, note)
							}
						}
					}
				}
				if desc := strings.TrimSpace(payload.Description); desc != "" {
					parts = append(parts, desc)
				}
			}
		}
	}
	return strings.Join(parts, "\n")
}
