package catalog

// Users — GET /users, POST /users (convite), PUT /users/{id}/memberships,
// PUT /users/{id}/driver-profile e POST /users/{id}/suspend.
//
// Convite (Parte 8.4): e-mail inexistente cria users + auth_tokens(invite,
// 7 d) com as memberships no payload e envia o link por e-mail (Resend
// direto; Etapa 6 troca pela fila); e-mail existente só cria memberships.
// Mudança de membership invalida as sessões do usuário (Parte 6.2).

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	openapi_types "github.com/oapi-codegen/runtime/types"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/auth"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

// ListUsers — GET /users (admin/manager/viewer) com filtro q e keyset.
func (h *API) ListUsers(ctx context.Context, request genapi.ListUsersRequestObject) (genapi.ListUsersResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ListUsers401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !hasAnyRole(p, genapi.MembershipRoleTenantAdmin, genapi.MembershipRoleManager, genapi.MembershipRoleViewer) {
		return genapi.ListUsers403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	cursor, err := parseCursor(request.Params.Cursor)
	if err != nil {
		return genapi.ListUsersdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 400, Body: problemOf(err)}, nil
	}
	limit := pageLimit(request.Params.Limit)
	page := genapi.UserPage{Items: []genapi.UserWithMemberships{}}
	err = h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		params := dbgen.ListUsersByTenantParams{TenantID: &p.ActiveTenantID, Cursor: cursor, Lim: int32(limit)}
		if request.Params.Q != nil && *request.Params.Q != "" {
			params.Q = pgtype.Text{String: *request.Params.Q, Valid: true}
		}
		users, err := q.ListUsersByTenant(ctx, params)
		if err != nil {
			return fmt.Errorf("users: listar: %w", err)
		}
		ids := make([]uuid.UUID, len(users))
		for i, u := range users {
			ids[i] = u.ID
		}
		byUser := map[uuid.UUID][]genapi.Membership{}
		if len(ids) > 0 {
			ms, err := q.ListMembershipsByUserIDs(ctx, ids)
			if err != nil {
				return fmt.Errorf("users: memberships: %w", err)
			}
			for _, m := range ms {
				byUser[m.UserID] = append(byUser[m.UserID], mapMembership(m))
			}
		}
		for _, u := range users {
			ms := byUser[u.ID]
			if ms == nil {
				ms = []genapi.Membership{}
			}
			page.Items = append(page.Items, genapi.UserWithMemberships{User: mapUser(u), Memberships: ms})
		}
		if len(users) == limit {
			next := users[len(users)-1].ID.String()
			page.NextCursor = &next
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("handler list users: %w", err)
	}
	return genapi.ListUsers200JSONResponse(page), nil
}

// validateMembershipInputs aplica as regras de escopo do convite/PUT:
// scope tenant só o tenant ativo; scope unit precisa existir no tenant;
// scope partner e papel partner_admin não são criados por estas rotas.
func validateMembershipInputs(ctx context.Context, q *dbgen.Queries, tenantID uuid.UUID, ms []genapi.MembershipInput) error {
	for i, m := range ms {
		field := fmt.Sprintf("memberships[%d]", i)
		switch m.ScopeType {
		case genapi.ScopeTypeTenant:
			if m.ScopeId != tenantID {
				return fieldErr(field+".scope_id", "scope tenant deve ser o tenant ativo")
			}
		case genapi.ScopeTypeUnit:
			if _, err := q.GetUnit(ctx, m.ScopeId); errors.Is(err, pgx.ErrNoRows) {
				return fieldErr(field+".scope_id", "unidade não encontrada no tenant")
			} else if err != nil {
				return fmt.Errorf("memberships: validar unidade: %w", err)
			}
		default:
			return fieldErr(field+".scope_type", "scope_type deve ser tenant ou unit")
		}
		if m.Role == genapi.MembershipRolePartnerAdmin {
			return fieldErr(field+".role", "partner_admin não é atribuído por esta rota")
		}
	}
	return nil
}

// invitePayload — jsonb de auth_tokens.payload dos convites (Parte 8.3);
// o AcceptInvite da Etapa 3 materializa essas memberships.
type invitePayload struct {
	Memberships []struct {
		ScopeType string    `json:"scope_type"`
		ScopeID   uuid.UUID `json:"scope_id"`
		TenantID  uuid.UUID `json:"tenant_id"`
		Role      string    `json:"role"`
	} `json:"memberships"`
}

// InviteUser — POST /users (admin): convida por e-mail (202 sempre que a
// entrada é válida — existência do e-mail não é revelada pela rota pública,
// mas aqui o caller é admin autenticado e a resposta distingue existing_user).
func (h *API) InviteUser(ctx context.Context, request genapi.InviteUserRequestObject) (genapi.InviteUserResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.InviteUser401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.InviteUser403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if request.Body == nil || len(request.Body.Memberships) == 0 {
		return genapi.InviteUser400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("memberships", "ao menos uma membership é obrigatória")))}, nil
	}
	in := request.Body
	email := strings.ToLower(strings.TrimSpace(string(in.Email)))

	// valida escopos dentro de uma tx de leitura do tenant ativo
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		return validateMembershipInputs(ctx, q, p.ActiveTenantID, in.Memberships)
	})
	if err != nil {
		var vErr *ValidationError
		if errors.As(err, &vErr) {
			return genapi.InviteUser400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
					problemOf(err))}, nil
		}
		return nil, fmt.Errorf("handler invite: validar memberships: %w", err)
	}

	// o e-mail é resolvido globalmente pela função security definer (6.2)
	lookup, err := dbgen.New(h.svc.pools.API).AuthLookup(ctx, email)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, fmt.Errorf("handler invite: auth_lookup: %w", err)
	}

	if err == nil {
		// e-mail já existe: só garante as memberships (idempotente), sem e-mail
		var user dbgen.User
		err := h.svc.pools.WithRequestTx(ctx, kxdb.Scope{UserID: lookup.UserID, TenantID: p.ActiveTenantID}, func(tx pgx.Tx) error {
			q := dbgen.New(tx)
			for _, m := range in.Memberships {
				if err := q.EnsureMembership(ctx, ensureParams(lookup.UserID, p.ActiveTenantID, m)); err != nil {
					return fmt.Errorf("invite: membership: %w", err)
				}
			}
			u, err := q.GetUser(ctx, lookup.UserID)
			if err != nil {
				return fmt.Errorf("invite: usuário: %w", err)
			}
			user = u
			return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.user_invite", "user", u.ID,
				map[string]any{"email": email, "existing_user": true}, remoteIP(ctx))
		})
		if err != nil {
			return nil, fmt.Errorf("handler invite: %w", err)
		}
		return genapi.InviteUser202JSONResponse{
			Email:        openapi_types.Email(email),
			Invited:      false,
			ExistingUser: true,
			User:         ptr(mapUser(user)),
		}, nil
	}

	// e-mail novo: cria o usuário pendente + token de convite e envia o link
	newID, err := uuid.NewV7()
	if err != nil {
		return nil, fmt.Errorf("handler invite: uuid: %w", err)
	}
	name := email
	if in.Name != nil && strings.TrimSpace(*in.Name) != "" {
		name = strings.TrimSpace(*in.Name)
	} else if i := strings.Index(email, "@"); i > 0 {
		name = email[:i]
	}
	token, err := auth.OpaqueToken()
	if err != nil {
		return nil, fmt.Errorf("handler invite: token: %w", err)
	}
	var payload invitePayload
	for _, m := range in.Memberships {
		payload.Memberships = append(payload.Memberships, struct {
			ScopeType string    `json:"scope_type"`
			ScopeID   uuid.UUID `json:"scope_id"`
			TenantID  uuid.UUID `json:"tenant_id"`
			Role      string    `json:"role"`
		}{ScopeType: string(m.ScopeType), ScopeID: m.ScopeId, TenantID: p.ActiveTenantID, Role: string(m.Role)})
	}
	payloadJSON, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("handler invite: payload: %w", err)
	}
	sum := sha256.Sum256([]byte(token))
	var user dbgen.User
	err = h.svc.pools.WithRequestTx(ctx, kxdb.Scope{UserID: newID, TenantID: p.ActiveTenantID}, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		u, err := q.CreateUserInvited(ctx, dbgen.CreateUserInvitedParams{ID: newID, Email: email, Name: name})
		if err != nil {
			return fmt.Errorf("invite: criar usuário: %w", err)
		}
		user = u
		if _, err := q.CreateAuthToken(ctx, dbgen.CreateAuthTokenParams{
			UserID:    newID,
			Kind:      "invite",
			TokenHash: sum[:],
			TenantID:  &p.ActiveTenantID,
			Payload:   payloadJSON,
			ExpiresAt: pgtype.Timestamptz{Time: time.Now().Add(auth.InviteTokenTTL).UTC(), Valid: true},
		}); err != nil {
			return fmt.Errorf("invite: auth_token: %w", err)
		}
		// Outbox (Etapa 6): o e-mail de convite entra na fila na mesma tx —
		// a entrega acontece no drenador de notifications.
		if h.svc.mailQueue != nil {
			link := h.svc.cfg.WebOrigin + "/convite/" + token
			if err := h.svc.mailQueue.EnqueueEmail(ctx, tx, p.ActiveTenantID, newID,
				"Convite para o HyperFleet",
				fmt.Sprintf(`<p>Você foi convidado para o HyperFleet.</p><p><a href="%s">Criar sua conta</a> (válido por 7 dias).</p>`, link)); err != nil {
				return fmt.Errorf("invite: enfileirar e-mail: %w", err)
			}
		}
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.user_invite", "user", u.ID,
			map[string]any{"email": email, "existing_user": false}, remoteIP(ctx))
	})
	if err != nil {
		return nil, fmt.Errorf("handler invite: %w", err)
	}
	return genapi.InviteUser202JSONResponse{
		Email:        openapi_types.Email(email),
		Invited:      true,
		ExistingUser: false,
		User:         ptr(mapUser(user)),
	}, nil
}

func ensureParams(userID, tenantID uuid.UUID, m genapi.MembershipInput) dbgen.EnsureMembershipParams {
	return dbgen.EnsureMembershipParams{
		UserID:    userID,
		ScopeType: string(m.ScopeType),
		ScopeID:   m.ScopeId,
		TenantID:  &tenantID,
		Role:      string(m.Role),
	}
}

func ptr[T any](v T) *T { return &v }

// SetMemberships — PUT /users/{id}/memberships (admin): substitui as
// memberships do tenant ativo e invalida as sessões do usuário (Parte 6.2).
func (h *API) SetMemberships(ctx context.Context, request genapi.SetMembershipsRequestObject) (genapi.SetMembershipsResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.SetMemberships401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.SetMemberships403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if request.Body == nil {
		return genapi.SetMemberships400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo ausente")))}, nil
	}
	in := request.Body
	out := genapi.UserWithMemberships{Memberships: []genapi.Membership{}}
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		u, err := q.GetUser(ctx, request.Id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return fmt.Errorf("memberships: usuário: %w", err)
		}
		if err := validateMembershipInputs(ctx, q, p.ActiveTenantID, in.Memberships); err != nil {
			return err
		}
		if err := q.DeleteMembershipsByUserAndTenant(ctx, dbgen.DeleteMembershipsByUserAndTenantParams{
			UserID:   request.Id,
			TenantID: &p.ActiveTenantID,
		}); err != nil {
			return fmt.Errorf("memberships: limpar: %w", err)
		}
		for _, m := range in.Memberships {
			if _, err := q.CreateMembership(ctx, dbgen.CreateMembershipParams{
				UserID:    request.Id,
				ScopeType: string(m.ScopeType),
				ScopeID:   m.ScopeId,
				TenantID:  &p.ActiveTenantID,
				Role:      string(m.Role),
			}); err != nil {
				return fmt.Errorf("memberships: criar: %w", err)
			}
		}
		if err := insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.user_memberships", "user", request.Id,
			map[string]any{"count": len(in.Memberships)}, remoteIP(ctx)); err != nil {
			return err
		}
		out.User = mapUser(u)
		ms, err := q.ListMembershipsByUserIDs(ctx, []uuid.UUID{request.Id})
		if err != nil {
			return fmt.Errorf("memberships: reler: %w", err)
		}
		for _, m := range ms {
			out.Memberships = append(out.Memberships, mapMembership(m))
		}
		return nil
	})
	if err != nil {
		var vErr *ValidationError
		switch {
		case errors.As(err, &vErr):
			return genapi.SetMemberships400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
					problemOf(err))}, nil
		case errors.Is(err, ErrNotFound):
			return genapi.SetMemberships404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		}
		return nil, fmt.Errorf("handler set memberships: %w", err)
	}
	if h.svc.sessions != nil {
		if err := h.svc.sessions.InvalidateSessions(ctx, request.Id); err != nil {
			return nil, fmt.Errorf("handler set memberships: invalidar sessões: %w", err)
		}
	}
	return genapi.SetMemberships200JSONResponse(out), nil
}

// SetDriverProfile — PUT /users/{id}/driver-profile (admin): CNH e documento
// encriptados em AES-256-GCM (key_version atual, default k1). Semântica de
// PUT: campos ausentes viram NULL. Auditoria sem PII (só os campos tocados).
func (h *API) SetDriverProfile(ctx context.Context, request genapi.SetDriverProfileRequestObject) (genapi.SetDriverProfileResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.SetDriverProfile401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.SetDriverProfile403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if request.Body == nil {
		return genapi.SetDriverProfile400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo ausente")))}, nil
	}
	in := request.Body
	params := dbgen.UpsertDriverProfileParams{
		UserID:     request.Id,
		TenantID:   p.ActiveTenantID,
		KeyVersion: h.svc.fieldKeyVersion,
	}
	var fields []string
	if in.CnhNumber != nil {
		enc, err := auth.EncryptField(h.svc.fieldKey, []byte(*in.CnhNumber))
		if err != nil {
			return nil, fmt.Errorf("driver profile: cifrar cnh: %w", err)
		}
		params.CnhNumberEnc = enc
		fields = append(fields, "cnh_number")
	}
	if in.CnhCategory != nil {
		params.CnhCategory = pgTextVal(*in.CnhCategory)
		fields = append(fields, "cnh_category")
	}
	if in.CnhExpiry != nil {
		params.CnhExpiry = pgtype.Date{Time: in.CnhExpiry.Time, Valid: true}
		fields = append(fields, "cnh_expiry")
	}
	if in.DocumentBase64 != nil {
		raw, err := base64.StdEncoding.DecodeString(*in.DocumentBase64)
		if err != nil {
			return genapi.SetDriverProfile400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
					problemOf(fieldErr("document_base64", "base64 inválido")))}, nil
		}
		enc, err := auth.EncryptField(h.svc.fieldKey, raw)
		if err != nil {
			return nil, fmt.Errorf("driver profile: cifrar documento: %w", err)
		}
		params.DocumentEnc = enc
		fields = append(fields, "document")
	}

	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		if _, err := q.GetUser(ctx, request.Id); errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return fmt.Errorf("driver profile: usuário: %w", err)
		}
		if _, err := q.UpsertDriverProfile(ctx, params); err != nil {
			return fmt.Errorf("driver profile: upsert: %w", err)
		}
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.driver_profile_set", "user", request.Id,
			map[string]any{"fields": fields}, remoteIP(ctx))
	})
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return genapi.SetDriverProfile404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		}
		return nil, fmt.Errorf("handler driver profile: %w", err)
	}
	return genapi.SetDriverProfile204Response{}, nil
}

// SuspendUserInTenant — POST /users/{id}/suspend (admin): remove as
// memberships do tenant (não toca users, que é global — Parte 5) e invalida
// as sessões do usuário.
func (h *API) SuspendUserInTenant(ctx context.Context, request genapi.SuspendUserInTenantRequestObject) (genapi.SuspendUserInTenantResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.SuspendUserInTenant401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.SuspendUserInTenant403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		if _, err := q.GetUser(ctx, request.Id); errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return fmt.Errorf("suspend: usuário: %w", err)
		}
		if err := q.DeleteMembershipsByUserAndTenant(ctx, dbgen.DeleteMembershipsByUserAndTenantParams{
			UserID:   request.Id,
			TenantID: &p.ActiveTenantID,
		}); err != nil {
			return fmt.Errorf("suspend: remover memberships: %w", err)
		}
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.user_suspend", "user", request.Id, nil, remoteIP(ctx))
	})
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return genapi.SuspendUserInTenant404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		}
		return nil, fmt.Errorf("handler suspend: %w", err)
	}
	if h.svc.sessions != nil {
		if err := h.svc.sessions.InvalidateSessions(ctx, request.Id); err != nil {
			return nil, fmt.Errorf("handler suspend: invalidar sessões: %w", err)
		}
	}
	return genapi.SuspendUserInTenant204Response{}, nil
}
