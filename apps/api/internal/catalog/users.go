package catalog

// Users — GET /users, POST /users (convite), PUT /users/{id}/memberships,
// PUT /users/{id}/driver-profile e POST /users/{id}/suspend.
//
// Convite (Parte 8.4): e-mail inexistente cria users + auth_tokens(invite,
// 7 d) com as memberships no payload e envia o link por e-mail (Resend
// direto; Etapa 6 troca pela fila); e-mail existente só cria memberships.
// Mudança de membership invalida as sessões do usuário (Parte 6.2).

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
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

type userWithMembershipsJSON struct {
	User                  genapi.User         `json:"user"`
	Memberships           []genapi.Membership `json:"memberships"`
	CanRevealConfidential bool                `json:"can_reveal_confidential"`
}

func (response userWithMembershipsJSON) VisitSetMembershipsResponse(w http.ResponseWriter) error {
	var buf bytes.Buffer
	if err := json.NewEncoder(&buf).Encode(response); err != nil {
		return err
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_, err := buf.WriteTo(w)
	return err
}

type userPage200Response struct {
	Items      []userWithMembershipsJSON `json:"items"`
	NextCursor *string                   `json:"next_cursor,omitempty"`
}

func (response userPage200Response) VisitListUsersResponse(w http.ResponseWriter) error {
	var buf bytes.Buffer
	if err := json.NewEncoder(&buf).Encode(response); err != nil {
		return err
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_, err := buf.WriteTo(w)
	return err
}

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
	page := userPage200Response{Items: []userWithMembershipsJSON{}}
	err = h.svc.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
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
		canRevealByUser := map[uuid.UUID]bool{}
		if len(ids) > 0 {
			ms, err := q.ListMembershipsByUserIDs(ctx, ids)
			if err != nil {
				return fmt.Errorf("users: memberships: %w", err)
			}
			for _, m := range ms {
				byUser[m.UserID] = append(byUser[m.UserID], mapMembership(m))
			}
			rows, err := tx.Query(ctx, `
				select user_id
				  from user_confidential_access
				 where tenant_id = $1
				   and user_id = any($2)
				   and can_reveal_confidential = true`,
				p.ActiveTenantID, ids)
			if err != nil {
				return fmt.Errorf("users: permissão dados protegidos: %w", err)
			}
			for rows.Next() {
				var uid uuid.UUID
				if err := rows.Scan(&uid); err != nil {
					rows.Close()
					return fmt.Errorf("users: ler permissão dados protegidos: %w", err)
				}
				canRevealByUser[uid] = true
			}
			rows.Close()
			if err := rows.Err(); err != nil {
				return fmt.Errorf("users: iterar permissão dados protegidos: %w", err)
			}
		}
		// convites em aberto vêm no topo da primeira página: o convidado ainda não tem vínculo com a
		// empresa e, sem isto, não apareceria na lista (0108_pending_invites.sql)
		if cursor == nil {
			listed := make(map[uuid.UUID]bool, len(users))
			for _, u := range users {
				listed[u.ID] = true
			}
			pending, err := pendingInvites(ctx, tx, request.Params.Q)
			if err != nil {
				return err
			}
			for _, item := range pending {
				if !listed[item.User.Id] {
					page.Items = append(page.Items, userWithMembershipsJSON{
						User:                  item.User,
						Memberships:           item.Memberships,
						CanRevealConfidential: false,
					})
				}
			}
		}
		for _, u := range users {
			ms := byUser[u.ID]
			if ms == nil {
				ms = []genapi.Membership{}
			}
			page.Items = append(page.Items, userWithMembershipsJSON{
				User:                  mapUser(u),
				Memberships:           ms,
				CanRevealConfidential: canRevealByUser[u.ID],
			})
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
	return page, nil
}

// pendingInvites lista os convites em aberto da empresa da requisição, com os acessos previstos no
// convite. O id de cada acesso é derivado (o vínculo só nasce no aceite), estável entre chamadas.
func pendingInvites(ctx context.Context, tx pgx.Tx, q *string) ([]genapi.UserWithMemberships, error) {
	term := ""
	if q != nil {
		term = strings.TrimSpace(*q)
	}
	rows, err := tx.Query(ctx, `
		select user_id, email::text, name, invited_at, payload
		  from pending_invites_for_tenant()
		 where $1 = '' or name ilike '%' || $1 || '%' or email::text ilike '%' || $1 || '%'
		 order by invited_at desc, user_id`, term)
	if err != nil {
		return nil, fmt.Errorf("users: convites pendentes: %w", err)
	}
	defer rows.Close()
	out := []genapi.UserWithMemberships{}
	for rows.Next() {
		var id uuid.UUID
		var email, name string
		var invitedAt time.Time
		var raw []byte
		if err := rows.Scan(&id, &email, &name, &invitedAt, &raw); err != nil {
			return nil, fmt.Errorf("users: ler convite pendente: %w", err)
		}
		pending := true
		user := genapi.User{Id: id, Email: openapi_types.Email(email), Name: name, Status: genapi.UserStatusActive,
			CreatedAt: invitedAt, InvitePending: &pending}
		var payload invitePayload
		_ = json.Unmarshal(raw, &payload)
		ms := []genapi.Membership{}
		for _, m := range payload.Memberships {
			uid, tid := id, m.TenantID
			ms = append(ms, genapi.Membership{
				Id:        uuid.NewSHA1(id, []byte(m.ScopeType+"|"+m.ScopeID.String()+"|"+m.Role)),
				UserId:    &uid,
				ScopeType: genapi.ScopeType(m.ScopeType),
				ScopeId:   m.ScopeID,
				TenantId:  &tid,
				Role:      genapi.MembershipRole(m.Role),
			})
		}
		out = append(out, genapi.UserWithMemberships{User: user, Memberships: ms})
	}
	return out, rows.Err()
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
				return fieldErr(field+".scope_id", "O acesso da empresa deve apontar para a empresa atual.")
			}
		case genapi.ScopeTypeUnit:
			if _, err := q.GetUnit(ctx, m.ScopeId); errors.Is(err, pgx.ErrNoRows) {
				return fieldErr(field+".scope_id", "A filial escolhida não foi encontrada nesta empresa.")
			} else if err != nil {
				return fmt.Errorf("memberships: validar unidade: %w", err)
			}
		default:
			return fieldErr(field+".scope_type", "Escolha se o acesso vale para toda a empresa ou para uma filial específica.")
		}
		if m.Role == genapi.MembershipRolePartnerAdmin {
			return fieldErr(field+".role", "O perfil Administrador do parceiro não pode ser atribuído por esta tela.")
		}
	}
	return nil
}

type invitePayloadMembership struct {
	ScopeType string    `json:"scope_type"`
	ScopeID   uuid.UUID `json:"scope_id"`
	TenantID  uuid.UUID `json:"tenant_id"`
	Role      string    `json:"role"`
}

// invitePayload — jsonb de auth_tokens.payload dos convites (Parte 8.3);
// o AcceptInvite da Etapa 3 materializa essas memberships.
type invitePayload struct {
	Memberships []invitePayloadMembership `json:"memberships"`
}

// userHasCredentials informa se o usuário já possui credencial ativa (senha ou
// vínculo SSO). Contas criadas por convite ficam com auth = '{}' até o aceite.
func userHasCredentials(authJSON []byte) bool {
	if len(authJSON) == 0 {
		return false
	}
	var creds struct {
		PasswordHash string `json:"password_hash"`
		EntraOID     string `json:"entra_oid"`
	}
	if err := json.Unmarshal(authJSON, &creds); err != nil {
		return false
	}
	return strings.TrimSpace(creds.PasswordHash) != "" || strings.TrimSpace(creds.EntraOID) != ""
}

// mergeInviteMemberships preserva os acessos de convites pendentes anteriores
// na mesma empresa e acrescenta apenas os novos acessos, sem repetição.
func mergeInviteMemberships(existingPayloads [][]byte, tenantID uuid.UUID, incoming []genapi.MembershipInput) invitePayload {
	type membershipKey struct {
		scopeType string
		scopeID   uuid.UUID
		tenantID  uuid.UUID
		role      string
	}
	seen := make(map[membershipKey]struct{})
	out := invitePayload{Memberships: make([]invitePayloadMembership, 0, len(incoming))}
	add := func(m invitePayloadMembership) {
		if m.ScopeType == "" || m.Role == "" || m.ScopeID == uuid.Nil {
			return
		}
		k := membershipKey{scopeType: m.ScopeType, scopeID: m.ScopeID, tenantID: m.TenantID, role: m.Role}
		if _, exists := seen[k]; exists {
			return
		}
		seen[k] = struct{}{}
		out.Memberships = append(out.Memberships, m)
	}
	for _, raw := range existingPayloads {
		var prev invitePayload
		if err := json.Unmarshal(raw, &prev); err != nil {
			continue
		}
		for _, m := range prev.Memberships {
			if m.TenantID == uuid.Nil {
				m.TenantID = tenantID
			}
			add(m)
		}
	}
	for _, m := range incoming {
		add(invitePayloadMembership{
			ScopeType: string(m.ScopeType),
			ScopeID:   m.ScopeId,
			TenantID:  tenantID,
			Role:      string(m.Role),
		})
	}
	return out
}

// lookupUserIDByEmail resolve o usuário globalmente via auth_lookup(citext).
// Não usa dbgen.Queries.AuthLookup porque o código gerado faz Scan de
// password_hash em string não anulável e falha quando auth->>'password_hash'
// é NULL (usuário com convite pendente ou conta exclusivamente SSO).
func lookupUserIDByEmail(ctx context.Context, db dbgen.DBTX, email string) (uuid.UUID, bool, error) {
	var userID uuid.UUID
	var passwordHash pgtype.Text
	var status string
	err := db.QueryRow(ctx,
		`select t.user_id::uuid, t.password_hash::text, t.status::text
		 from auth_lookup($1::citext) as t(user_id, password_hash, status)`,
		email,
	).Scan(&userID, &passwordHash, &status)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, false, nil
	}
	if err != nil {
		return uuid.Nil, false, err
	}
	return userID, true, nil
}

// inviteExistingOrPendingUser trata o reenvio quando o e-mail já consta em users:
// se a conta já tem credencial, apenas acrescenta os novos acessos na empresa;
// se o convite ainda está pendente, acumula os acessos novos e renova/reenvia o convite.
func (h *API) inviteExistingOrPendingUser(
	ctx context.Context,
	p httpx.Principal,
	userID uuid.UUID,
	email string,
	in *genapi.InviteUserRequest,
) (genapi.InviteUserResponseObject, error) {
	token, err := auth.OpaqueToken()
	if err != nil {
		return nil, fmt.Errorf("handler invite: token: %w", err)
	}
	sum := sha256.Sum256([]byte(token))

	var user dbgen.User
	var invited bool
	var existingUser bool

	err = h.svc.pools.WithRequestTx(ctx, kxdb.Scope{UserID: userID, TenantID: p.ActiveTenantID}, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		u, err := q.GetUser(ctx, userID)
		if err != nil {
			return fmt.Errorf("invite: usuário: %w", err)
		}

		if userHasCredentials(u.Auth) {
			for _, m := range in.Memberships {
				if err := q.EnsureMembership(ctx, ensureParams(userID, p.ActiveTenantID, m)); err != nil {
					return fmt.Errorf("invite: membership: %w", err)
				}
			}
			user = u
			invited = false
			existingUser = true
			return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.user_invite", "user", u.ID,
				map[string]any{"email": email, "existing_user": true}, remoteIP(ctx))
		}

		if in.Name != nil {
			trimmedName := strings.TrimSpace(*in.Name)
			if trimmedName != "" && trimmedName != u.Name {
				if err := q.SetUserName(ctx, dbgen.SetUserNameParams{ID: userID, Name: trimmedName}); err != nil {
					return fmt.Errorf("invite: atualizar nome: %w", err)
				}
				u.Name = trimmedName
			}
		}

		rows, err := tx.Query(ctx,
			`select payload from auth_tokens
			 where user_id = $1 and kind = 'invite' and tenant_id = $2 and used_at is null
			 order by created_at asc, id asc`,
			userID, p.ActiveTenantID,
		)
		if err != nil {
			return fmt.Errorf("invite: ler convites pendentes: %w", err)
		}
		var prevPayloads [][]byte
		for rows.Next() {
			var raw []byte
			if err := rows.Scan(&raw); err != nil {
				rows.Close()
				return fmt.Errorf("invite: ler payload pendente: %w", err)
			}
			cp := make([]byte, len(raw))
			copy(cp, raw)
			prevPayloads = append(prevPayloads, cp)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return fmt.Errorf("invite: iterar convites pendentes: %w", err)
		}

		if _, err := tx.Exec(ctx,
			`update auth_tokens set used_at = now()
			 where user_id = $1 and kind = 'invite' and tenant_id = $2 and used_at is null`,
			userID, p.ActiveTenantID,
		); err != nil {
			return fmt.Errorf("invite: invalidar convites anteriores: %w", err)
		}

		merged := mergeInviteMemberships(prevPayloads, p.ActiveTenantID, in.Memberships)
		payloadJSON, err := json.Marshal(merged)
		if err != nil {
			return fmt.Errorf("invite: serializar payload: %w", err)
		}

		if _, err := q.CreateAuthToken(ctx, dbgen.CreateAuthTokenParams{
			UserID:    userID,
			Kind:      "invite",
			TokenHash: sum[:],
			TenantID:  &p.ActiveTenantID,
			Payload:   payloadJSON,
			ExpiresAt: pgtype.Timestamptz{Time: time.Now().Add(auth.InviteTokenTTL).UTC(), Valid: true},
		}); err != nil {
			return fmt.Errorf("invite: auth_token: %w", err)
		}

		if h.svc.mailQueue != nil {
			link := h.svc.cfg.WebOrigin + "/convite/" + token
			if err := h.svc.mailQueue.EnqueueEmail(ctx, tx, p.ActiveTenantID, userID,
				"Convite para o HyperFleet",
				fmt.Sprintf(`<p>Você foi convidado para o HyperFleet.</p><p><a href="%s">Criar sua conta</a> (válido por 7 dias).</p>`, link)); err != nil {
				return fmt.Errorf("invite: enfileirar e-mail: %w", err)
			}
		}

		user = u
		invited = true
		existingUser = false
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.user_invite", "user", u.ID,
			map[string]any{"email": email, "existing_user": false, "resent": true}, remoteIP(ctx))
	})
	if err != nil {
		return nil, fmt.Errorf("handler invite: %w", err)
	}
	out := genapi.InviteUser202JSONResponse{
		Email:        openapi_types.Email(email),
		Invited:      invited,
		ExistingUser: existingUser,
		User:         ptr(mapUser(user)),
	}
	if invited {
		out.InviteUrl = h.inviteURLWhenNoEmail(token)
	}
	return out, nil
}

// inviteURLWhenNoEmail devolve o link do convite só quando o e-mail não sai de verdade: com o envio
// ligado, o link (que vale como credencial por 7 dias) segue apenas por e-mail.
func (h *API) inviteURLWhenNoEmail(token string) *string {
	if h.svc.cfg.EmailDelivery {
		return nil
	}
	link := h.svc.cfg.WebOrigin + "/convite/" + token
	return &link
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
				problemOf(fieldErr("memberships", "Adicione pelo menos um perfil de acesso.")))}, nil
	}
	in := request.Body
	email := strings.ToLower(strings.TrimSpace(string(in.Email)))
	if email == "" {
		return genapi.InviteUser400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("email", "Informe um e-mail válido.")))}, nil
	}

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
	existingID, found, err := lookupUserIDByEmail(ctx, h.svc.pools.API, email)
	if err != nil {
		return nil, fmt.Errorf("handler invite: auth_lookup: %w", err)
	}
	if found {
		return h.inviteExistingOrPendingUser(ctx, p, existingID, email, in)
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
	payload := mergeInviteMemberships(nil, p.ActiveTenantID, in.Memberships)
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
		if isUniqueViolation(err) {
			racedID, racedFound, lerr := lookupUserIDByEmail(ctx, h.svc.pools.API, email)
			if lerr == nil && racedFound {
				return h.inviteExistingOrPendingUser(ctx, p, racedID, email, in)
			}
		}
		return nil, fmt.Errorf("handler invite: %w", err)
	}
	return genapi.InviteUser202JSONResponse{
		Email:        openapi_types.Email(email),
		Invited:      true,
		ExistingUser: false,
		User:         ptr(mapUser(user)),
		InviteUrl:    h.inviteURLWhenNoEmail(token),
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
// memberships do tenant ativo, grava a permissão "Ver dados protegidos"
// (migração 0112) e invalida as sessões do usuário (Parte 6.2).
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
	hasManagerOrViewer := false
	hasTenantAdmin := false
	for _, m := range in.Memberships {
		if m.Role == genapi.MembershipRoleManager || m.Role == genapi.MembershipRoleViewer {
			hasManagerOrViewer = true
		}
		if m.Role == genapi.MembershipRoleTenantAdmin {
			hasTenantAdmin = true
		}
	}
	if in.CanRevealConfidential != nil && *in.CanRevealConfidential && !hasManagerOrViewer && !hasTenantAdmin {
		return genapi.SetMemberships400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("can_reveal_confidential", "A permissão para ver dados protegidos vale apenas para os perfis Gestor e Somente leitura.")))}, nil
	}

	out := userWithMembershipsJSON{Memberships: []genapi.Membership{}}
	err := h.svc.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
		u, err := q.GetUser(ctx, request.Id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return fmt.Errorf("memberships: usuário: %w", err)
		}
		if err := validateMembershipInputs(ctx, q, p.ActiveTenantID, in.Memberships); err != nil {
			return err
		}
		var prevReveal bool
		err = tx.QueryRow(ctx, `
			select can_reveal_confidential
			  from user_confidential_access
			 where tenant_id = $1 and user_id = $2`,
			p.ActiveTenantID, request.Id).Scan(&prevReveal)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("memberships: ler permissão dados protegidos: %w", err)
		}
		canReveal := prevReveal
		if in.CanRevealConfidential != nil {
			canReveal = *in.CanRevealConfidential
		}
		if !hasManagerOrViewer {
			canReveal = false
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
		if _, err := tx.Exec(ctx, `
			insert into user_confidential_access (tenant_id, user_id, can_reveal_confidential, updated_by, updated_at)
			values ($1, $2, $3, $4, now())
			on conflict (tenant_id, user_id) do update
			   set can_reveal_confidential = excluded.can_reveal_confidential,
			       updated_by = excluded.updated_by,
			       updated_at = now()`,
			p.ActiveTenantID, request.Id, canReveal, p.UserID); err != nil {
			return fmt.Errorf("memberships: gravar permissão dados protegidos: %w", err)
		}
		auditDiff := map[string]any{
			"count":                   len(in.Memberships),
			"can_reveal_confidential": canReveal,
		}
		if prevReveal != canReveal {
			auditDiff["previous_can_reveal_confidential"] = prevReveal
		}
		if err := insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.user_memberships", "user", request.Id,
			auditDiff, remoteIP(ctx)); err != nil {
			return err
		}
		out.User = mapUser(u)
		out.CanRevealConfidential = canReveal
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
	return out, nil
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
	err := h.svc.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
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
		if _, err := tx.Exec(ctx,
			`delete from user_confidential_access where tenant_id = $1 and user_id = $2`,
			p.ActiveTenantID, request.Id); err != nil {
			return fmt.Errorf("suspend: remover permissão dados protegidos: %w", err)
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
