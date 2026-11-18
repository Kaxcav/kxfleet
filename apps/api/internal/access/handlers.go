package access

// Rotas da central (OpenAPI strict): catálogo, projeção, rascunho, publicação,
// histórico e restauração. Admin = regra isAdmin de hoje (tenant_admin do tenant
// ativo; partner_admin conta). GET /access/catalog e GET /me/access: qualquer autenticado.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/redis/go-redis/v9"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/auth"
	"kxfleet/api/internal/platform/httpx"
)

// ssoReauthWindow: conta só com SSO confirma a identidade com sessão iniciada há
// menos que isto.
const ssoReauthWindow = 15 * time.Minute

// Limite de tentativas da confirmação de identidade: depois de 5 senhas erradas
// em 15 minutos para o mesmo usuário, 429 até a janela passar.
const (
	confirmMaxFails = 5
	confirmWindow   = 15 * time.Minute
)

// NewConfirmAttemptGuard monta o guarda de tentativas sobre o Redis da API.
func NewConfirmAttemptGuard(rdb *redis.Client) *auth.AttemptGuard {
	return auth.NewAttemptGuard(rdb, confirmMaxFails, confirmWindow)
}

// API implementa as operações access* da StrictServerInterface.
type API struct {
	svc *Service
}

func NewAPI(svc *Service) *API { return &API{svc: svc} }

// Service devolve o serviço (portões e leitor de política) para a composição do mux.
func (a *API) Service() *Service { return a.svc }

// apiErr é um erro de domínio com a resposta Problem correspondente.
type apiErr struct {
	status int
	code   string
	title  string
	detail string
	fields []FieldError
	// retryAfter > 0 vira o cabeçalho Retry-After (429).
	retryAfter time.Duration
}

func (e *apiErr) Error() string { return e.code + ": " + e.detail }

func (e *apiErr) problem() genapi.Problem {
	p := genapi.Problem{Type: "urn:kxfleet:" + e.code, Title: e.title, Status: e.status}
	if e.detail != "" {
		d := e.detail
		p.Detail = &d
	}
	if len(e.fields) > 0 {
		fs := make([]genapi.FieldError, len(e.fields))
		for i, f := range e.fields {
			fs[i] = genapi.FieldError{Field: f.Field, Message: f.Message}
		}
		p.Errors = &fs
	}
	return p
}

func errUnauthorized() *apiErr {
	return &apiErr{status: 401, code: httpx.CodeUnauthorized, title: "Não autenticado", detail: "autenticação necessária"}
}
func errForbidden() *apiErr {
	return &apiErr{status: 403, code: httpx.CodeForbidden, title: "Acesso negado", detail: "apenas administradores gerenciam a Central de controle"}
}
func errUnavailable(err error) *apiErr {
	slog.Error("access: política indisponível", "err", err)
	return &apiErr{status: 503, code: "policy_unavailable", title: "Serviço indisponível", detail: "não foi possível ler a política da Central de controle"}
}
func errUnprocessable(code, detail string, fields ...FieldError) *apiErr {
	return &apiErr{status: 422, code: code, title: "Entidade não processável", detail: detail, fields: fields}
}
func errDraftConflict(detail string) *apiErr {
	return &apiErr{status: 409, code: "draft_conflict", title: "Conflito", detail: detail}
}
func errInternal(err error) error { return fmt.Errorf("access: %w", err) }

// ---- helpers ---------------------------------------------------------------

func isAdmin(p httpx.Principal) bool { return p.HasRole(genapi.MembershipRoleTenantAdmin) }

func remoteIP(ctx context.Context) *netip.Addr {
	parts := httpx.HTTPPartsFrom(ctx)
	if parts == nil || parts.Request == nil {
		return nil
	}
	host, _, err := net.SplitHostPort(parts.Request.RemoteAddr)
	if err != nil {
		host = parts.Request.RemoteAddr
	}
	addr, err := netip.ParseAddr(host)
	if err != nil {
		return nil
	}
	return &addr
}

func insertAudit(ctx context.Context, q *dbgen.Queries, tenantID, actorID uuid.UUID, action string, targetID uuid.UUID, diff any) error {
	raw, err := json.Marshal(diff)
	if err != nil {
		return fmt.Errorf("audit: serializar: %w", err)
	}
	_, err = q.InsertAuditLog(ctx, dbgen.InsertAuditLogParams{
		TenantID: &tenantID, ActorUserID: &actorID, Action: action,
		TargetType: "access_policy", TargetID: &targetID, Diff: raw, Ip: remoteIP(ctx),
	})
	if err != nil {
		return fmt.Errorf("audit: inserir: %w", err)
	}
	return nil
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func timeOf(ts pgtype.Timestamptz) time.Time { return ts.Time.UTC() }

func timePtr(ts pgtype.Timestamptz) *time.Time {
	if !ts.Valid {
		return nil
	}
	t := ts.Time.UTC()
	return &t
}

func sameInstant(a, b time.Time) bool {
	return a.Truncate(time.Microsecond).Equal(b.Truncate(time.Microsecond))
}

func docOf(d Document) genapi.AccessPolicyDocument {
	n := d.Normalized()
	if len(n.Modules) == 0 {
		return genapi.AccessPolicyDocument{}
	}
	m := n.Modules
	return genapi.AccessPolicyDocument{Modules: &m}
}

func docFromAPI(d genapi.AccessPolicyDocument) Document {
	if d.Modules == nil {
		return Document{}
	}
	return Document{Modules: *d.Modules}
}

func changesOf(cs []Change) []genapi.AccessChange {
	out := make([]genapi.AccessChange, len(cs))
	for i, c := range cs {
		cons := c.Consequence
		out[i] = genapi.AccessChange{ToggleId: c.ToggleID, Label: c.Label, From: c.From, To: c.To, Consequence: &cons}
	}
	return out
}

func changesJSON(cs []Change) []map[string]any {
	out := make([]map[string]any, len(cs))
	for i, c := range cs {
		out[i] = map[string]any{"toggle_id": c.ToggleID, "label": c.Label, "from": c.From, "to": c.To, "consequence": c.Consequence}
	}
	return out
}

func (s *Service) userName(ctx context.Context, q *dbgen.Queries, id *uuid.UUID) *string {
	if id == nil {
		return nil
	}
	name, err := q.GetUserNameByID(ctx, *id)
	if err != nil || name == "" {
		return nil
	}
	return &name
}

// buildState monta AccessPolicyState dentro da tx do chamador.
func (s *Service) buildState(ctx context.Context, q *dbgen.Queries, tenantID uuid.UUID) (genapi.AccessPolicyState, error) {
	var state genapi.AccessPolicyState
	pubDoc := Document{}
	pub, err := q.GetPublishedAccessPolicy(ctx, tenantID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		// sem política publicada: versão 0 sintética (tudo no padrão)
		created := time.Now().UTC()
		if t, terr := q.GetTenant(ctx, tenantID); terr == nil && t.CreatedAt.Valid {
			created = timeOf(t.CreatedAt)
		}
		state.Published = genapi.AccessPolicyVersion{Version: 0, Status: "published", Document: genapi.AccessPolicyDocument{}, CreatedAt: created}
	case err != nil:
		return state, err
	default:
		pubDoc, err = ParseDocument(pub.Document)
		if err != nil {
			return state, err
		}
		prevDoc := Document{}
		if prev, perr := q.GetAccessPolicyByVersion(ctx, dbgen.GetAccessPolicyByVersionParams{TenantID: tenantID, Version: pub.Version - 1}); perr == nil {
			prevDoc, _ = ParseDocument(prev.Document)
		}
		ch := changesOf(Diff(prevDoc, pubDoc))
		state.Published = genapi.AccessPolicyVersion{
			Version: int(pub.Version), Status: pub.Status, Document: docOf(pubDoc),
			Note: noteOf(pub.Note), CreatedAt: timeOf(pub.CreatedAt), PublishedAt: timePtr(pub.PublishedAt),
			PublishedByName: s.userName(ctx, q, pub.PublishedBy), Changes: &ch,
		}
	}
	draft, err := q.GetDraftAccessPolicy(ctx, tenantID)
	if errors.Is(err, pgx.ErrNoRows) {
		return state, nil
	}
	if err != nil {
		return state, err
	}
	dDoc, err := ParseDocument(draft.Document)
	if err != nil {
		return state, err
	}
	state.Draft = &genapi.AccessPolicyDraft{
		BaseVersion: int(draft.Version) - 1, Changes: changesOf(Diff(pubDoc, dDoc)), Document: docOf(dDoc),
		UpdatedAt: timeOf(draft.UpdatedAt), UpdatedByName: s.userName(ctx, q, draft.UpdatedBy),
	}
	return state, nil
}

func noteOf(t pgtype.Text) *string {
	if !t.Valid || t.String == "" {
		return nil
	}
	s := t.String
	return &s
}

// ---- catálogo e projeção ------------------------------------------------------

func (a *API) GetAccessCatalog(ctx context.Context, _ genapi.GetAccessCatalogRequestObject) (genapi.GetAccessCatalogResponseObject, error) {
	if _, ok := httpx.PrincipalFrom(ctx); !ok {
		return genapi.GetAccessCatalogdefaultApplicationProblemPlusJSONResponse{StatusCode: 401, Body: errUnauthorized().problem()}, nil
	}
	out := genapi.AccessCatalog{Toggles: make([]genapi.AccessToggle, 0, len(toggles))}
	for _, t := range toggles {
		desc, cons := t.Description, t.Consequence
		tg := genapi.AccessToggle{
			Id: t.ID, Label: t.Label, Group: t.Group, Origin: t.Origin, Core: false, DefaultEnabled: true,
			Description: &desc, Consequence: &cons,
		}
		if t.ParentID != "" {
			parent := t.ParentID
			tg.ParentId = &parent
		}
		out.Toggles = append(out.Toggles, tg)
	}
	return genapi.GetAccessCatalog200JSONResponse(out), nil
}

func (a *API) GetMyAccess(ctx context.Context, _ genapi.GetMyAccessRequestObject) (genapi.GetMyAccessResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.GetMyAccessdefaultApplicationProblemPlusJSONResponse{StatusCode: 401, Body: errUnauthorized().problem()}, nil
	}
	pol, err := a.svc.Policy(ctx, p.ActiveTenantID)
	if err != nil {
		return genapi.GetMyAccessdefaultApplicationProblemPlusJSONResponse{StatusCode: 503, Body: errUnavailable(err).problem()}, nil
	}
	return genapi.GetMyAccess200JSONResponse(Projection(pol)), nil
}

// Projection monta a projeção do contrato (valor efetivo de todas as chaves).
func Projection(p *Policy) genapi.AccessProjection {
	return genapi.AccessProjection{PolicyVersion: p.Version(), Modules: p.Projection()}
}

// ---- política (admin) ---------------------------------------------------------

func (a *API) GetAccessPolicy(ctx context.Context, _ genapi.GetAccessPolicyRequestObject) (genapi.GetAccessPolicyResponseObject, error) {
	p, ae := adminPrincipal(ctx)
	if ae != nil {
		return genapi.GetAccessPolicydefaultApplicationProblemPlusJSONResponse{StatusCode: ae.status, Body: ae.problem()}, nil
	}
	var state genapi.AccessPolicyState
	err := a.svc.pools.WithRequestTx(ctx, p.Scope, func(tx pgx.Tx) error {
		var err error
		state, err = a.svc.buildState(ctx, dbgen.New(tx), p.ActiveTenantID)
		return err
	})
	if err != nil {
		return nil, errInternal(err)
	}
	return genapi.GetAccessPolicy200JSONResponse(state), nil
}

func adminPrincipal(ctx context.Context) (httpx.Principal, *apiErr) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return p, errUnauthorized()
	}
	if !isAdmin(p) {
		return p, errForbidden()
	}
	return p, nil
}

func (a *API) PutAccessPolicyDraft(ctx context.Context, request genapi.PutAccessPolicyDraftRequestObject) (genapi.PutAccessPolicyDraftResponseObject, error) {
	fail := func(e *apiErr) (genapi.PutAccessPolicyDraftResponseObject, error) {
		return genapi.PutAccessPolicyDraftdefaultApplicationProblemPlusJSONResponse{StatusCode: e.status, Body: e.problem()}, nil
	}
	p, ae := adminPrincipal(ctx)
	if ae != nil {
		return fail(ae)
	}
	if request.Body == nil {
		return fail(errUnprocessable("policy_invalid", "corpo ausente", FieldError{Field: "document", Message: "obrigatório"}))
	}
	doc := docFromAPI(request.Body.Document)
	if fe := Validate(doc); len(fe) > 0 {
		return fail(errUnprocessable("policy_invalid", "o documento da política é inválido", fe...))
	}
	var state genapi.AccessPolicyState
	err := a.svc.pools.WithRequestTx(ctx, p.Scope, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		if e := a.saveDraft(ctx, q, p, doc, request.Body.ExpectedUpdatedAt); e != nil {
			return e
		}
		var err error
		state, err = a.svc.buildState(ctx, q, p.ActiveTenantID)
		return err
	})
	if err != nil {
		var e *apiErr
		if errors.As(err, &e) {
			return fail(e)
		}
		if isUniqueViolation(err) { // dois admins criando o primeiro rascunho ao mesmo tempo
			return fail(errDraftConflict("outro administrador criou o rascunho agora; recarregue"))
		}
		return nil, errInternal(err)
	}
	return genapi.PutAccessPolicyDraft200JSONResponse(state), nil
}

// saveDraft cria ou substitui o rascunho com conflito otimista: sem rascunho, o
// cliente não pode ter um updated_at; com rascunho, tem que ter o atual.
func (a *API) saveDraft(ctx context.Context, q *dbgen.Queries, p httpx.Principal, doc Document, expected *time.Time) error {
	cur, err := q.GetDraftAccessPolicyForUpdate(ctx, p.ActiveTenantID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		if expected != nil {
			return errDraftConflict("o rascunho foi descartado ou publicado por outra pessoa; recarregue")
		}
		next, nerr := q.NextAccessPolicyVersion(ctx, p.ActiveTenantID)
		if nerr != nil {
			return nerr
		}
		_, ierr := q.InsertAccessPolicyDraft(ctx, dbgen.InsertAccessPolicyDraftParams{
			TenantID: p.ActiveTenantID, Version: next, Document: doc.Marshal(), CreatedBy: &p.UserID})
		return ierr
	case err != nil:
		return err
	}
	if expected == nil || !sameInstant(*expected, timeOf(cur.UpdatedAt)) {
		return errDraftConflict("o rascunho foi alterado por outra pessoa; recarregue")
	}
	_, err = q.UpdateAccessPolicyDraft(ctx, dbgen.UpdateAccessPolicyDraftParams{ID: cur.ID, Document: doc.Marshal(), UpdatedBy: &p.UserID})
	return err
}

func (a *API) DeleteAccessPolicyDraft(ctx context.Context, _ genapi.DeleteAccessPolicyDraftRequestObject) (genapi.DeleteAccessPolicyDraftResponseObject, error) {
	p, ae := adminPrincipal(ctx)
	if ae != nil {
		return genapi.DeleteAccessPolicyDraftdefaultApplicationProblemPlusJSONResponse{StatusCode: ae.status, Body: ae.problem()}, nil
	}
	err := a.svc.pools.WithRequestTx(ctx, p.Scope, func(tx pgx.Tx) error {
		_, err := dbgen.New(tx).DeleteAccessPolicyDraft(ctx, p.ActiveTenantID)
		return err
	})
	if err != nil {
		return nil, errInternal(err)
	}
	return genapi.DeleteAccessPolicyDraft204Response{}, nil
}

// confirmIdentity confirma a identidade de quem publica: senha da conta quando há
// senha local; conta só com SSO exige sessão web iniciada há menos de 15 minutos.
func (a *API) confirmIdentity(ctx context.Context, p httpx.Principal, password *string) *apiErr {
	var hash string
	err := a.svc.pools.WithRequestTx(ctx, p.Scope, func(tx pgx.Tx) error {
		u, err := dbgen.New(tx).GetUser(ctx, p.UserID)
		if err != nil {
			return err
		}
		var authDoc struct {
			PasswordHash string `json:"password_hash"`
		}
		_ = json.Unmarshal(u.Auth, &authDoc)
		hash = authDoc.PasswordHash
		return nil
	})
	if err != nil {
		slog.Error("access: ler usuário para confirmação", "err", err)
		return &apiErr{status: 500, code: httpx.CodeInternal, title: "Erro interno"}
	}
	if hash != "" {
		if password == nil || *password == "" {
			return &apiErr{status: 401, code: "reauth_required", title: "Confirmação necessária", detail: "informe a sua senha para publicar"}
		}
		guardKey := "access-confirm:" + p.UserID.String()
		if g := a.svc.attempts; g != nil {
			blocked, wait, gerr := g.Blocked(ctx, guardKey)
			if gerr != nil {
				// fail-open com log, como os demais limites: o Redis fora do ar não trava a publicação
				slog.Error("access: limite de tentativas indisponível", "err", gerr)
			} else if blocked {
				return &apiErr{status: 429, code: "too_many_attempts", title: "Muitas tentativas",
					detail:     "senha incorreta várias vezes; aguarde para tentar de novo",
					retryAfter: wait}
			}
		}
		if auth.VerifyPassword(*password, hash) != nil {
			if g := a.svc.attempts; g != nil {
				if gerr := g.RegisterFail(ctx, guardKey); gerr != nil {
					slog.Error("access: registrar falha de senha", "err", gerr)
				}
			}
			return &apiErr{status: 401, code: httpx.CodeInvalidCreds, title: "Não autenticado", detail: "senha incorreta"}
		}
		if g := a.svc.attempts; g != nil {
			if gerr := g.Reset(ctx, guardKey); gerr != nil {
				slog.Error("access: zerar falhas de senha", "err", gerr)
			}
		}
		return nil
	}
	if p.AuthMethod == "cookie" && !p.SessionCreatedAt.IsZero() && time.Since(p.SessionCreatedAt) < ssoReauthWindow {
		return nil
	}
	return &apiErr{status: 401, code: "reauth_required", title: "Confirmação necessária",
		detail: "conta sem senha local: entre novamente pelo SSO (sessão com menos de 15 minutos) para publicar"}
}

func (a *API) PublishAccessPolicyDraft(ctx context.Context, request genapi.PublishAccessPolicyDraftRequestObject) (genapi.PublishAccessPolicyDraftResponseObject, error) {
	fail := func(e *apiErr) (genapi.PublishAccessPolicyDraftResponseObject, error) {
		var out genapi.PublishAccessPolicyDraftResponseObject = genapi.PublishAccessPolicyDraftdefaultApplicationProblemPlusJSONResponse{StatusCode: e.status, Body: e.problem()}
		if e.retryAfter > 0 {
			out = retryAfterPublish{inner: out, seconds: int(e.retryAfter.Seconds()) + 1}
		}
		return out, nil
	}
	p, ae := adminPrincipal(ctx)
	if ae != nil {
		return fail(ae)
	}
	if request.Body == nil {
		return fail(errUnprocessable("policy_invalid", "corpo ausente", FieldError{Field: "note", Message: "obrigatório"}))
	}
	note := strings.TrimSpace(request.Body.Note)
	if note == "" {
		return fail(errUnprocessable("policy_invalid", "informe por que a mudança está sendo feita",
			FieldError{Field: "note", Message: "a nota é obrigatória"}))
	}
	if ae := a.confirmIdentity(ctx, p, request.Body.Password); ae != nil {
		return fail(ae)
	}
	var state genapi.AccessPolicyState
	err := a.svc.pools.WithRequestTx(ctx, p.Scope, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		draft, err := q.GetDraftAccessPolicyForUpdate(ctx, p.ActiveTenantID)
		if errors.Is(err, pgx.ErrNoRows) {
			return errUnprocessable("policy_invalid", "não há rascunho para publicar", FieldError{Field: "draft", Message: "nenhum rascunho"})
		}
		if err != nil {
			return err
		}
		if exp := request.Body.ExpectedUpdatedAt; exp != nil && !sameInstant(*exp, timeOf(draft.UpdatedAt)) {
			return errDraftConflict("o rascunho foi alterado por outra pessoa; recarregue")
		}
		dDoc, err := ParseDocument(draft.Document)
		if err != nil {
			return err
		}
		if fe := Validate(dDoc); len(fe) > 0 {
			return errUnprocessable("policy_invalid", "o documento da política é inválido", fe...)
		}
		pubDoc := Document{}
		if pub, perr := q.GetPublishedAccessPolicy(ctx, p.ActiveTenantID); perr == nil {
			pubDoc, _ = ParseDocument(pub.Document)
		} else if !errors.Is(perr, pgx.ErrNoRows) {
			return perr
		}
		changes := Diff(pubDoc, dDoc)
		if len(changes) == 0 {
			return errUnprocessable("policy_invalid", "o rascunho não muda nada em relação à versão publicada",
				FieldError{Field: "document", Message: "sem mudanças"})
		}
		if _, err := q.SupersedePublishedAccessPolicy(ctx, p.ActiveTenantID); err != nil {
			return err
		}
		pubRow, err := q.PublishAccessPolicyDraft(ctx, dbgen.PublishAccessPolicyDraftParams{
			ID: draft.ID, Note: pgtype.Text{String: note, Valid: true}, PublishedBy: &p.UserID})
		if err != nil {
			return err
		}
		if err := insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "access.policy_publish", pubRow.ID,
			map[string]any{"version": pubRow.Version, "note": note, "changes": changesJSON(changes)}); err != nil {
			return err
		}
		state, err = a.svc.buildState(ctx, q, p.ActiveTenantID)
		return err
	})
	if err != nil {
		var e *apiErr
		if errors.As(err, &e) {
			return fail(e)
		}
		if isUniqueViolation(err) {
			return fail(errDraftConflict("a política foi publicada por outra pessoa agora; recarregue"))
		}
		return nil, errInternal(err)
	}
	return genapi.PublishAccessPolicyDraft200JSONResponse(state), nil
}

// historyItems devolve as versões não-rascunho, da mais nova à mais antiga, com
// as mudanças em relação à versão imediatamente anterior.
func (s *Service) historyItems(ctx context.Context, q *dbgen.Queries, tenantID uuid.UUID) ([]genapi.AccessPolicyVersion, error) {
	rows, err := q.ListAccessPolicyHistory(ctx, tenantID)
	if err != nil {
		return nil, err
	}
	out := make([]genapi.AccessPolicyVersion, 0, len(rows))
	for i, r := range rows {
		doc, err := ParseDocument(r.Document)
		if err != nil {
			return nil, err
		}
		prev := Document{}
		if i+1 < len(rows) {
			prev, _ = ParseDocument(rows[i+1].Document)
		}
		ch := changesOf(Diff(prev, doc))
		v := genapi.AccessPolicyVersion{
			Version: int(r.Version), Status: r.Status, Document: docOf(doc), Note: noteOf(r.Note),
			CreatedAt: timeOf(r.CreatedAt), PublishedAt: timePtr(r.PublishedAt), Changes: &ch,
		}
		if r.PublishedByName != "" {
			n := r.PublishedByName
			v.PublishedByName = &n
		}
		out = append(out, v)
	}
	return out, nil
}

func (a *API) ListAccessPolicyVersions(ctx context.Context, _ genapi.ListAccessPolicyVersionsRequestObject) (genapi.ListAccessPolicyVersionsResponseObject, error) {
	p, ae := adminPrincipal(ctx)
	if ae != nil {
		return genapi.ListAccessPolicyVersionsdefaultApplicationProblemPlusJSONResponse{StatusCode: ae.status, Body: ae.problem()}, nil
	}
	var items []genapi.AccessPolicyVersion
	err := a.svc.pools.WithRequestTx(ctx, p.Scope, func(tx pgx.Tx) error {
		var err error
		items, err = a.svc.historyItems(ctx, dbgen.New(tx), p.ActiveTenantID)
		return err
	})
	if err != nil {
		return nil, errInternal(err)
	}
	return genapi.ListAccessPolicyVersions200JSONResponse{Items: items}, nil
}

func (a *API) GetAccessPolicyVersion(ctx context.Context, request genapi.GetAccessPolicyVersionRequestObject) (genapi.GetAccessPolicyVersionResponseObject, error) {
	p, ae := adminPrincipal(ctx)
	if ae != nil {
		return genapi.GetAccessPolicyVersiondefaultApplicationProblemPlusJSONResponse{StatusCode: ae.status, Body: ae.problem()}, nil
	}
	var found *genapi.AccessPolicyVersion
	err := a.svc.pools.WithRequestTx(ctx, p.Scope, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		items, err := a.svc.historyItems(ctx, q, p.ActiveTenantID)
		if err != nil {
			return err
		}
		for i := range items {
			if items[i].Version == request.V {
				items[i].PublishedByName = a.svc.userNameOfVersion(ctx, q, p.ActiveTenantID, request.V)
				found = &items[i]
			}
		}
		return nil
	})
	if err != nil {
		return nil, errInternal(err)
	}
	if found == nil {
		return genapi.GetAccessPolicyVersion404ApplicationProblemPlusJSONResponse{
			NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
				(&apiErr{status: 404, code: httpx.CodeNotFound, title: "Não encontrado", detail: "versão inexistente"}).problem())}, nil
	}
	return genapi.GetAccessPolicyVersion200JSONResponse(*found), nil
}

func (s *Service) userNameOfVersion(ctx context.Context, q *dbgen.Queries, tenantID uuid.UUID, v int) *string {
	row, err := q.GetAccessPolicyByVersion(ctx, dbgen.GetAccessPolicyByVersionParams{TenantID: tenantID, Version: int32(v)})
	if err != nil {
		return nil
	}
	return s.userName(ctx, q, row.PublishedBy)
}

func (a *API) RestoreAccessPolicyVersion(ctx context.Context, request genapi.RestoreAccessPolicyVersionRequestObject) (genapi.RestoreAccessPolicyVersionResponseObject, error) {
	p, ae := adminPrincipal(ctx)
	if ae != nil {
		return genapi.RestoreAccessPolicyVersiondefaultApplicationProblemPlusJSONResponse{StatusCode: ae.status, Body: ae.problem()}, nil
	}
	var state genapi.AccessPolicyState
	notFound := false
	err := a.svc.pools.WithRequestTx(ctx, p.Scope, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		src, err := q.GetAccessPolicyByVersion(ctx, dbgen.GetAccessPolicyByVersionParams{TenantID: p.ActiveTenantID, Version: int32(request.V)})
		if errors.Is(err, pgx.ErrNoRows) {
			notFound = true
			return nil
		}
		if err != nil {
			return err
		}
		doc, err := ParseDocument(src.Document)
		if err != nil {
			return err
		}
		// Restaurar substitui o rascunho existente (a pessoa pediu explicitamente).
		cur, err := q.GetDraftAccessPolicyForUpdate(ctx, p.ActiveTenantID)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			next, nerr := q.NextAccessPolicyVersion(ctx, p.ActiveTenantID)
			if nerr != nil {
				return nerr
			}
			_, err = q.InsertAccessPolicyDraft(ctx, dbgen.InsertAccessPolicyDraftParams{
				TenantID: p.ActiveTenantID, Version: next, Document: doc.Marshal(), CreatedBy: &p.UserID})
		case err == nil:
			_, err = q.UpdateAccessPolicyDraft(ctx, dbgen.UpdateAccessPolicyDraftParams{ID: cur.ID, Document: doc.Marshal(), UpdatedBy: &p.UserID})
		}
		if err != nil {
			return err
		}
		if err := insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "access.policy_restore", src.ID,
			map[string]any{"restored_version": request.V}); err != nil {
			return err
		}
		state, err = a.svc.buildState(ctx, q, p.ActiveTenantID)
		return err
	})
	if err != nil {
		return nil, errInternal(err)
	}
	if notFound {
		return genapi.RestoreAccessPolicyVersion404ApplicationProblemPlusJSONResponse{
			NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
				(&apiErr{status: 404, code: httpx.CodeNotFound, title: "Não encontrado", detail: "versão inexistente"}).problem())}, nil
	}
	return genapi.RestoreAccessPolicyVersion200JSONResponse(state), nil
}

// retryAfterPublish acrescenta Retry-After à resposta de problema do publish (o
// contrato "default" não declara cabeçalhos, então o envelope é nosso).
type retryAfterPublish struct {
	inner   genapi.PublishAccessPolicyDraftResponseObject
	seconds int
}

func (r retryAfterPublish) VisitPublishAccessPolicyDraftResponse(w http.ResponseWriter) error {
	w.Header().Set("Retry-After", strconv.Itoa(r.seconds))
	return r.inner.VisitPublishAccessPolicyDraftResponse(w)
}
