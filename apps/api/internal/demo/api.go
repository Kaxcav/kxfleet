package demo

// api.go — handlers strict da ETAPA 7: POST /v1/demo/seed e POST /v1/demo/live
// (contrato da Parte 3.4, tags ops). Só respondem com DEMO_MODE=true e papel
// partner_admin (Parte 9); qualquer outro caso → 403. Ambos são 202: o
// trabalho acontece em background (seed minutos; injetor rate × duração).

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

// Erros de domínio do módulo demo (Problem RFC 9457, Parte 8.5).
var (
	ErrNotFound  = errors.New("demo: não encontrado")
	ErrForbidden = errors.New("demo: acesso negado")
	ErrConflict  = errors.New("demo: conflito")
)

// ValidationError carrega os field errors do Problem 400.
type ValidationError struct {
	Fields []genapi.FieldError
}

func (e *ValidationError) Error() string {
	if len(e.Fields) == 0 {
		return "demo: validação falhou"
	}
	return "demo: validação falhou: " + e.Fields[0].Field + ": " + e.Fields[0].Message
}

func fieldErr(field, msg string) *ValidationError {
	return &ValidationError{Fields: []genapi.FieldError{{Field: field, Message: msg}}}
}

// problemOf mapeia os erros do módulo para Problem (cópia deliberada do
// padrão dos demais módulos — o pacote não importa identity/checklist).
func problemOf(err error) genapi.Problem {
	status, code, title := 500, httpx.CodeInternal, "Erro interno"
	var detail string
	var vErr *ValidationError
	switch {
	case errors.As(err, &vErr):
		status, code, title = 400, httpx.CodeValidationFailed, "Requisição inválida"
	case errors.Is(err, ErrNotFound):
		status, code, title = 404, httpx.CodeNotFound, "Não encontrado"
	case errors.Is(err, ErrForbidden):
		status, code, title = 403, httpx.CodeForbidden, "Acesso negado"
	case errors.Is(err, ErrConflict):
		status, code, title = 409, httpx.CodeConflict, "Conflito"
	}
	p := genapi.Problem{Type: "urn:kxfleet:" + code, Title: title, Status: status}
	if detail != "" {
		p.Detail = &detail
	}
	if vErr != nil && len(vErr.Fields) > 0 {
		p.Errors = &vErr.Fields
	}
	return p
}

// API implementa as operações strict demoSeed/demoLive do contrato.
type API struct {
	svc      *Service
	demoMode bool
}

// NewAPI monta os handlers (demoMode vem da config, Parte 8.5).
func NewAPI(svc *Service, demoMode bool) *API { return &API{svc: svc, demoMode: demoMode} }

// DemoSeed — 202 e seed em background. Idempotente: reexecutar apaga e
// recria só o conteúdo do parceiro hypercloud.
func (h *API) DemoSeed(ctx context.Context, _ genapi.DemoSeedRequestObject) (genapi.DemoSeedResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.DemoSeed401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !h.authorized(p) {
		return genapi.DemoSeeddefaultApplicationProblemPlusJSONResponse{
			StatusCode: 403, Body: problemOf(ErrForbidden)}, nil
	}
	if err := h.audit(ctx, p.UserID, "demo.seed", map[string]any{"trigger": "api"}); err != nil {
		return nil, fmt.Errorf("demo: auditoria do seed: %w", err)
	}

	// contexto desvinculado do request: o seed dura minutos e o cliente
	// recebe 202 imediatamente.
	seedCtx := context.WithoutCancel(ctx)
	go func() {
		stats, err := h.svc.Seed(seedCtx, SeedOptions{})
		if err != nil {
			slog.Error("demo: seed falhou", "err", err)
			return
		}
		raw, _ := json.Marshal(stats.Checklists)
		slog.Info("demo: seed concluído via API", "elapsed", stats.Elapsed.String(),
			"checklists", string(raw), "default_partitions", stats.DefaultParts)
	}()
	return genapi.DemoSeed202Response{}, nil
}

// DemoLive — 202 e injetor em background por rate × duração.
func (h *API) DemoLive(ctx context.Context, request genapi.DemoLiveRequestObject) (genapi.DemoLiveResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.DemoLive401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !h.authorized(p) {
		return genapi.DemoLivedefaultApplicationProblemPlusJSONResponse{
			StatusCode: 403, Body: problemOf(ErrForbidden)}, nil
	}
	if request.Body == nil {
		return genapi.DemoLive400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo obrigatório")))}, nil
	}
	if err := h.svc.StartLive(ctx, LiveOptions{
		RatePerMin: request.Body.RatePerMin, DurationMin: request.Body.DurationMin,
	}); err != nil {
		var vErr *ValidationError
		if errors.As(err, &vErr) {
			return genapi.DemoLive400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
					problemOf(vErr))}, nil
		}
		if errors.Is(err, ErrLiveRunning) || errors.Is(err, ErrSeedRunning) {
			return genapi.DemoLivedefaultApplicationProblemPlusJSONResponse{
				StatusCode: 409, Body: problemOf(ErrConflict)}, nil
		}
		return nil, fmt.Errorf("demo: iniciar injetor: %w", err)
	}
	if err := h.audit(ctx, p.UserID, "demo.live", map[string]any{
		"rate_per_min": request.Body.RatePerMin, "duration_min": request.Body.DurationMin,
	}); err != nil {
		return nil, fmt.Errorf("demo: auditoria do injetor: %w", err)
	}
	return genapi.DemoLive202Response{}, nil
}

// authorized: DEMO_MODE=true E partner_admin (Parte 9).
func (h *API) authorized(p httpx.Principal) bool {
	return h.demoMode && p.IsPartnerAdmin()
}

// audit registra a ação em audit_log (tenant NULL: ação de parceiro).
func (h *API) audit(ctx context.Context, actor uuid.UUID, action string, diff map[string]any) error {
	raw, err := json.Marshal(diff)
	if err != nil {
		return fmt.Errorf("demo: diff de auditoria: %w", err)
	}
	return h.svc.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		targetID := demoID("partner/" + PartnerSlug)
		return dbgen.New(tx).InsertDemoAudit(ctx, dbgen.InsertDemoAuditParams{
			ActorUserID: &actor, Action: action, TargetType: "demo",
			TargetID: &targetID, Diff: raw,
		})
	})
}
