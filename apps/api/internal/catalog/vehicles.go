package catalog

// Vehicles — GET/POST /vehicles, GET/PATCH /vehicles/{id},
// POST /vehicles/{id}/block|unblock e GET /vehicles/qr/{code}.
//
// Placa Mercosul normalizada em maiúsculas e validada pela regex da Parte
// 6.3; qr_code é gerado pelo banco; block/unblock auditam e emitem
// vehicle.blocked/vehicle.unblocked na mesma transação (Parte 3.4/8.4).

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/events"
	"kxfleet/api/internal/platform/httpx"
)

var plateRe = regexp.MustCompile(`^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$`)

// normalizePlate valida a placa Mercosul (Parte 6.3) após normalizar.
func normalizePlate(raw string) (string, error) {
	plate := strings.ToUpper(strings.TrimSpace(raw))
	if !plateRe.MatchString(plate) {
		return "", fieldErr("plate", "placa fora do padrão Mercosul (ex.: ABC1D23)")
	}
	return plate, nil
}

func duplicatePlateErr(plate string) error {
	return conflictErr(fmt.Sprintf("Já existe um ativo com a placa %s nesta empresa.", plate))
}

func vehicleStatusLabel(status string) string {
	switch status {
	case "active":
		return "Ativo"
	case "blocked":
		return "Bloqueado"
	case "maintenance":
		return "Em manutenção"
	case "inactive":
		return "Inativo"
	default:
		return "atual"
	}
}

// ListVehicles — GET /vehicles com filtros unit/status/q e keyset por id;
// principal unit-scoped (manager/inspector/driver/viewer de unidade) só vê
// veículos das suas unidades (Parte 6.2).
func (h *API) ListVehicles(ctx context.Context, request genapi.ListVehiclesRequestObject) (genapi.ListVehiclesResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ListVehicles401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	cursor, err := parseCursor(request.Params.Cursor)
	if err != nil {
		return genapi.ListVehiclesdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 400, Body: problemOf(err)}, nil
	}
	limit := pageLimit(request.Params.Limit)
	scoped := scopeUnitIDs(p)
	page := genapi.VehiclePage{Items: []genapi.Vehicle{}}
	if scoped != nil && len(scoped) == 0 {
		return genapi.ListVehicles200JSONResponse(page), nil
	}
	params := dbgen.ListVehiclesParams{
		TenantID:     p.ActiveTenantID,
		UnitID:       request.Params.UnitId,
		Cursor:       cursor,
		ScopeUnitIds: scoped,
		Lim:          int32(limit),
	}
	if request.Params.Status != nil {
		params.Status = pgtype.Text{String: string(*request.Params.Status), Valid: true}
	}
	if request.Params.Q != nil && *request.Params.Q != "" {
		params.Q = pgtype.Text{String: *request.Params.Q, Valid: true}
	}
	if request.Params.Overdue != nil {
		params.Overdue = pgtype.Bool{Bool: *request.Params.Overdue, Valid: true}
	}
	err = h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		rows, err := q.ListVehicles(ctx, params)
		if err != nil {
			return fmt.Errorf("vehicles: listar: %w", err)
		}
		for _, v := range rows {
			page.Items = append(page.Items, mapVehicle(v))
		}
		if len(rows) == limit {
			next := rows[len(rows)-1].ID.String()
			page.NextCursor = &next
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("handler list vehicles: %w", err)
	}
	return genapi.ListVehicles200JSONResponse(page), nil
}

// CreateVehicle — POST /vehicles (admin): placa normalizada/validada,
// unit_id precisa pertencer ao tenant, placa única por tenant → 409.
func (h *API) CreateVehicle(ctx context.Context, request genapi.CreateVehicleRequestObject) (genapi.CreateVehicleResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.CreateVehicle401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.CreateVehicle403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if request.Body == nil {
		return genapi.CreateVehicle400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo ausente")))}, nil
	}
	in := request.Body
	plate, err := normalizePlate(in.Plate)
	if err != nil {
		return genapi.CreateVehicle400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(err))}, nil
	}
	metadata := []byte("{}") // metadata jsonb not null default '{}'
	if in.Metadata != nil {
		metadata, err = json.Marshal(in.Metadata)
		if err != nil {
			return nil, fmt.Errorf("vehicle: serializar metadata: %w", err)
		}
	}

	var vehicle dbgen.Vehicle
	err = h.svc.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
		if in.UnitId != nil {
			if _, err := q.GetUnit(ctx, *in.UnitId); errors.Is(err, pgx.ErrNoRows) {
				return fieldErr("unit_id", "unidade não encontrada no tenant")
			} else if err != nil {
				return fmt.Errorf("vehicle: validar unidade: %w", err)
			}
		}
		v, err := q.CreateVehicle(ctx, dbgen.CreateVehicleParams{
			TenantID:    p.ActiveTenantID,
			UnitID:      in.UnitId,
			Plate:       plate,
			Kind:        string(in.Kind),
			Brand:       pgText(in.Brand),
			Model:       pgText(in.Model),
			Year:        pgInt(in.Year),
			FleetNumber: pgText(in.FleetNumber),
			Metadata:    metadata,
		})
		if err != nil {
			if isUniqueViolation(err) {
				return duplicatePlateErr(plate)
			}
			return fmt.Errorf("vehicle: criar: %w", err)
		}
		vehicle = v
		// Etapa 6 (decisão #22): o consumidor de métricas cria o
		// vehicle_state inicial a partir deste evento.
		if err := events.Emit(ctx, tx, events.Event{
			TenantID: p.ActiveTenantID, Type: "vehicle.created",
			AggregateType: "vehicle", AggregateID: v.ID,
			Payload: map[string]any{"vehicle_id": v.ID.String(), "unit_id": v.UnitID},
		}); err != nil {
			return err
		}
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.vehicle_create", "vehicle", v.ID,
			map[string]any{"plate": v.Plate, "kind": v.Kind}, remoteIP(ctx))
	})
	if err != nil {
		var vErr *ValidationError
		switch {
		case errors.As(err, &vErr):
			return genapi.CreateVehicle400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
					problemOf(err))}, nil
		case errors.Is(err, ErrConflict):
			return genapi.CreateVehicle409ApplicationProblemPlusJSONResponse{
				ConflictApplicationProblemPlusJSONResponse: genapi.ConflictApplicationProblemPlusJSONResponse(
					problemOf(err))}, nil
		}
		return nil, fmt.Errorf("handler create vehicle: %w", err)
	}
	return genapi.CreateVehicle201JSONResponse(mapVehicle(vehicle)), nil
}

// GetVehicle — GET /vehicles/{id}: qualquer papel autenticado; fora do
// tenant (RLS) ou do escopo unit[] → 404 (não vaza existência).
func (h *API) GetVehicle(ctx context.Context, request genapi.GetVehicleRequestObject) (genapi.GetVehicleResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.GetVehicle401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	var vehicle dbgen.Vehicle
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		v, err := q.GetVehicle(ctx, request.Id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("vehicle: ler: %w", err)
		}
		vehicle = v
		return nil
	})
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return genapi.GetVehicle404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		}
		return nil, fmt.Errorf("handler get vehicle: %w", err)
	}
	if !inUnitScope(p, vehicle.UnitID) {
		return genapi.GetVehicle404ApplicationProblemPlusJSONResponse{
			NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
				problemOf(ErrNotFound))}, nil
	}
	return genapi.GetVehicle200JSONResponse(mapVehicle(vehicle)), nil
}

// GetVehicleByQR — GET /vehicles/qr/{code}: respeita o tenant (RLS) e ignora
// unidade de propósito (Parte 8.4: o QR é lido na pista, antes de saber a
// unidade; o escopo fino é aplicado na hora de criar o checklist).
func (h *API) GetVehicleByQR(ctx context.Context, request genapi.GetVehicleByQRRequestObject) (genapi.GetVehicleByQRResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.GetVehicleByQR401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	var vehicle dbgen.Vehicle
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		v, err := q.GetVehicleByQR(ctx, request.Code)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("vehicle: ler por qr: %w", err)
		}
		vehicle = v
		return nil
	})
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return genapi.GetVehicleByQR404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		}
		return nil, fmt.Errorf("handler get vehicle by qr: %w", err)
	}
	return genapi.GetVehicleByQR200JSONResponse(mapVehicle(vehicle)), nil
}

// UpdateVehicle — PATCH /vehicles/{id} (admin). Status: active⇄maintenance e
// qualquer→inactive; transições de/para blocked só via /block//unblock (409).
func (h *API) UpdateVehicle(ctx context.Context, request genapi.UpdateVehicleRequestObject) (genapi.UpdateVehicleResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.UpdateVehicle401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.UpdateVehicle403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if request.Body == nil {
		return genapi.UpdateVehicle400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo ausente")))}, nil
	}
	in := request.Body
	var plate *string
	if in.Plate != nil {
		pl, err := normalizePlate(*in.Plate)
		if err != nil {
			return genapi.UpdateVehicle400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
					problemOf(err))}, nil
		}
		plate = &pl
	}
	var metadata []byte
	if in.Metadata != nil {
		b, err := json.Marshal(in.Metadata)
		if err != nil {
			return nil, fmt.Errorf("vehicle: serializar metadata: %w", err)
		}
		metadata = b
	}

	var vehicle dbgen.Vehicle
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		cur, err := q.GetVehicle(ctx, request.Id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return fmt.Errorf("vehicle: ler atual: %w", err)
		}
		if !inUnitScope(p, cur.UnitID) {
			return ErrNotFound // fora do escopo unit[] não vaza existência
		}
		if in.Status != nil {
			if err := checkStatusTransition(cur.Status, string(*in.Status)); err != nil {
				return err
			}
		}
		if in.UnitId != nil {
			if _, err := q.GetUnit(ctx, *in.UnitId); errors.Is(err, pgx.ErrNoRows) {
				return fieldErr("unit_id", "unidade não encontrada no tenant")
			} else if err != nil {
				return fmt.Errorf("vehicle: validar unidade: %w", err)
			}
		}
		params := dbgen.UpdateVehicleParams{ID: request.Id, UnitID: in.UnitId, Metadata: metadata}
		if plate != nil {
			params.Plate = pgtype.Text{String: *plate, Valid: true}
		}
		if in.Kind != nil {
			params.Kind = pgtype.Text{String: string(*in.Kind), Valid: true}
		}
		if in.Brand != nil {
			params.Brand = pgTextVal(*in.Brand)
		}
		if in.Model != nil {
			params.Model = pgTextVal(*in.Model)
		}
		if in.Year != nil {
			params.Year = pgtype.Int4{Int32: int32(*in.Year), Valid: true}
		}
		if in.FleetNumber != nil {
			params.FleetNumber = pgTextVal(*in.FleetNumber)
		}
		if in.Status != nil {
			params.Status = pgtype.Text{String: string(*in.Status), Valid: true}
		}
		if in.OdometerKm != nil {
			params.OdometerKm = pgtype.Int4{Int32: int32(*in.OdometerKm), Valid: true}
		}
		v, err := q.UpdateVehicle(ctx, params)
		if err != nil {
			if isUniqueViolation(err) {
				dupPlate := cur.Plate
				if plate != nil {
					dupPlate = *plate
				}
				return duplicatePlateErr(dupPlate)
			}
			return fmt.Errorf("vehicle: atualizar: %w", err)
		}
		vehicle = v
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.vehicle_update", "vehicle", v.ID,
			map[string]any{"fields": vehiclePatchFields(in)}, remoteIP(ctx))
	})
	if err != nil {
		var vErr *ValidationError
		switch {
		case errors.As(err, &vErr):
			return genapi.UpdateVehicle400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
					problemOf(err))}, nil
		case errors.Is(err, ErrNotFound):
			return genapi.UpdateVehicle404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		case errors.Is(err, ErrConflict):
			return genapi.UpdateVehicledefaultApplicationProblemPlusJSONResponse{
				StatusCode: 409, Body: problemOf(err)}, nil
		}
		return nil, fmt.Errorf("handler update vehicle: %w", err)
	}
	return genapi.UpdateVehicle200JSONResponse(mapVehicle(vehicle)), nil
}

// checkStatusTransition aplica a máquina de estados do veículo (Parte 3.3):
// active⇄maintenance e qualquer→inactive pelo PATCH; blocked só entra/sai
// pelos endpoints dedicados (que emitem evento).
func checkStatusTransition(from, to string) error {
	if from == to {
		return nil
	}
	if to == "inactive" {
		return nil
	}
	if from == "blocked" {
		return conflictErr("Este ativo está bloqueado. Use a ação Liberar na página do ativo antes de mudar a situação.")
	}
	if to == "blocked" {
		return conflictErr("Para bloquear este ativo, use a ação Bloquear na página do ativo.")
	}
	if (from == "active" && to == "maintenance") || (from == "maintenance" && to == "active") {
		return nil
	}
	// inactive só sai por reativação administrativa direta para active
	if from == "inactive" && to == "active" {
		return nil
	}
	if from == "inactive" && to == "maintenance" {
		return conflictErr("Reative o ativo (situação Ativo) antes de colocá-lo em manutenção.")
	}
	return conflictErr(fmt.Sprintf("Não é permitido mudar a situação de %s para %s.", vehicleStatusLabel(from), vehicleStatusLabel(to)))
}

func vehiclePatchFields(in *genapi.VehiclePatch) []string {
	var out []string
	if in.Plate != nil {
		out = append(out, "plate")
	}
	if in.Kind != nil {
		out = append(out, "kind")
	}
	if in.Brand != nil || in.Model != nil || in.Year != nil {
		out = append(out, "brand_model_year")
	}
	if in.FleetNumber != nil {
		out = append(out, "fleet_number")
	}
	if in.UnitId != nil {
		out = append(out, "unit_id")
	}
	if in.Status != nil {
		out = append(out, "status")
	}
	if in.OdometerKm != nil {
		out = append(out, "odometer_km")
	}
	if in.Metadata != nil {
		out = append(out, "metadata")
	}
	return out
}

// BlockVehicle — POST /vehicles/{id}/block (admin/manager): active→blocked;
// já blocked → 200 idempotente sem novo evento/auditoria; demais → 409.
// Emite vehicle.blocked e audita na mesma tx (Parte 3.4).
// RotateVehicleQR — POST /vehicles/{id}/qr/rotate (manager/admin): gera um código QR novo para o
// ativo. O código antigo deixa de abrir o ativo (adesivo perdido ou copiado); a etiqueta precisa ser
// impressa de novo. O aplicativo recebe o código novo na próxima sincronização.
func (h *API) RotateVehicleQR(ctx context.Context, request genapi.RotateVehicleQRRequestObject) (genapi.RotateVehicleQRResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.RotateVehicleQR401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !hasAnyRole(p, genapi.MembershipRoleTenantAdmin, genapi.MembershipRoleManager) {
		return genapi.RotateVehicleQR403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	var vehicle dbgen.Vehicle
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		cur, err := q.GetVehicle(ctx, request.Id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return fmt.Errorf("vehicle: ler: %w", err)
		}
		if !inUnitScope(p, cur.UnitID) {
			return ErrForbidden
		}
		v, err := q.RotateVehicleQR(ctx, cur.ID)
		if err != nil {
			return fmt.Errorf("vehicle: trocar qr: %w", err)
		}
		vehicle = v
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.vehicle_qr_rotate", "vehicle", v.ID, nil, remoteIP(ctx))
	})
	if err != nil {
		switch {
		case errors.Is(err, ErrNotFound):
			return genapi.RotateVehicleQR404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		case errors.Is(err, ErrForbidden):
			return genapi.RotateVehicleQR403ApplicationProblemPlusJSONResponse{
				ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
					problemOf(ErrForbidden))}, nil
		}
		return nil, fmt.Errorf("handler rotate vehicle qr: %w", err)
	}
	return genapi.RotateVehicleQR200JSONResponse(mapVehicle(vehicle)), nil
}

func (h *API) BlockVehicle(ctx context.Context, request genapi.BlockVehicleRequestObject) (genapi.BlockVehicleResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.BlockVehicle401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !hasAnyRole(p, genapi.MembershipRoleTenantAdmin, genapi.MembershipRoleManager) {
		return genapi.BlockVehicle403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	var reason string
	if request.Body != nil && request.Body.Reason != nil {
		reason = *request.Body.Reason
	}

	var vehicle dbgen.Vehicle
	err := h.svc.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
		cur, err := q.GetVehicle(ctx, request.Id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return fmt.Errorf("vehicle: ler: %w", err)
		}
		if !inUnitScope(p, cur.UnitID) {
			return ErrForbidden
		}
		switch cur.Status {
		case "blocked":
			vehicle = cur
			return nil // idempotente: sem novo evento/auditoria
		case "active":
		default:
			return conflictErr(fmt.Sprintf("Só ativos em uso podem ser bloqueados. A situação atual deste ativo é %s.", vehicleStatusLabel(cur.Status)))
		}
		v, err := q.SetVehicleStatus(ctx, dbgen.SetVehicleStatusParams{ID: cur.ID, Status: "blocked"})
		if err != nil {
			return fmt.Errorf("vehicle: bloquear: %w", err)
		}
		vehicle = v
		payload := map[string]any{"vehicle_id": v.ID.String(), "unit_id": v.UnitID, "reason": reason, "by": p.UserID.String()}
		if err := events.Emit(ctx, tx, events.Event{
			TenantID:      p.ActiveTenantID,
			Type:          "vehicle.blocked",
			AggregateType: "vehicle",
			AggregateID:   v.ID,
			Payload:       payload,
			ActorUserID:   &p.UserID,
		}); err != nil {
			return err
		}
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.vehicle_block", "vehicle", v.ID,
			map[string]any{"status": "blocked", "reason": reason}, remoteIP(ctx))
	})
	if err != nil {
		switch {
		case errors.Is(err, ErrNotFound):
			return genapi.BlockVehicle404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		case errors.Is(err, ErrForbidden):
			return genapi.BlockVehicle403ApplicationProblemPlusJSONResponse{
				ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
					problemOf(ErrForbidden))}, nil
		case errors.Is(err, ErrConflict):
			return genapi.BlockVehicledefaultApplicationProblemPlusJSONResponse{
				StatusCode: 409, Body: problemOf(err)}, nil
		}
		return nil, fmt.Errorf("handler block vehicle: %w", err)
	}
	return genapi.BlockVehicle200JSONResponse(mapVehicle(vehicle)), nil
}

// UnblockVehicle — POST /vehicles/{id}/unblock (admin/manager): blocked→active;
// já active → 200 idempotente sem novo evento; demais → 409.
func (h *API) UnblockVehicle(ctx context.Context, request genapi.UnblockVehicleRequestObject) (genapi.UnblockVehicleResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.UnblockVehicle401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !hasAnyRole(p, genapi.MembershipRoleTenantAdmin, genapi.MembershipRoleManager) {
		return genapi.UnblockVehicle403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}

	var vehicle dbgen.Vehicle
	err := h.svc.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
		cur, err := q.GetVehicle(ctx, request.Id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return fmt.Errorf("vehicle: ler: %w", err)
		}
		if !inUnitScope(p, cur.UnitID) {
			return ErrForbidden
		}
		switch cur.Status {
		case "active":
			vehicle = cur
			return nil // idempotente
		case "blocked":
		default:
			return conflictErr(fmt.Sprintf("Só ativos bloqueados podem ser liberados. A situação atual deste ativo é %s.", vehicleStatusLabel(cur.Status)))
		}
		v, err := q.SetVehicleStatus(ctx, dbgen.SetVehicleStatusParams{ID: cur.ID, Status: "active"})
		if err != nil {
			return fmt.Errorf("vehicle: desbloquear: %w", err)
		}
		vehicle = v
		payload := map[string]any{"vehicle_id": v.ID.String(), "unit_id": v.UnitID, "by": p.UserID.String()}
		if err := events.Emit(ctx, tx, events.Event{
			TenantID:      p.ActiveTenantID,
			Type:          "vehicle.unblocked",
			AggregateType: "vehicle",
			AggregateID:   v.ID,
			Payload:       payload,
			ActorUserID:   &p.UserID,
		}); err != nil {
			return err
		}
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.vehicle_unblock", "vehicle", v.ID,
			map[string]any{"status": "active"}, remoteIP(ctx))
	})
	if err != nil {
		switch {
		case errors.Is(err, ErrNotFound):
			return genapi.UnblockVehicle404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		case errors.Is(err, ErrForbidden):
			return genapi.UnblockVehicle403ApplicationProblemPlusJSONResponse{
				ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
					problemOf(ErrForbidden))}, nil
		case errors.Is(err, ErrConflict):
			return genapi.UnblockVehicledefaultApplicationProblemPlusJSONResponse{
				StatusCode: 409, Body: problemOf(err)}, nil
		}
		return nil, fmt.Errorf("handler unblock vehicle: %w", err)
	}
	return genapi.UnblockVehicle200JSONResponse(mapVehicle(vehicle)), nil
}
