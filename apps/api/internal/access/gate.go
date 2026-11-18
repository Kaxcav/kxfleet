package access

// Portão: dá efeito real às chaves nas rotas.
//   - StrictMiddleware: rotas do OpenAPI, por operationId (slot de StrictMiddlewareFunc);
//   - OpsMiddleware: rotas /ops/* (chi, fora do OpenAPI), por método + padrão de rota;
//   - PublicMiddleware: portais públicos por token (/public/ext/{scope}/{token}); o
//     tenant só é conhecido depois de resolver o token.
//
// Resposta de recusa: 403 Problem com código estável `module_disabled` e o id da
// chave no detail (e em errors[0] = {field: "toggle_id", message: <id>}).
// Falha ao ler a política: 503 `policy_unavailable` (só nas rotas COM chave; rota de
// núcleo nem chega a consultar a política). A política é lida uma vez por requisição
// e fica no contexto para os serviços que rodam depois.

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strings"

	"github.com/google/uuid"

	genapi "kxfleet/api/internal/gen/api"
	"kxfleet/api/internal/platform/httpx"
)

// CodeModuleDisabled é o código estável do Problem de chave desligada.
const CodeModuleDisabled = "module_disabled"

// ErrPortalNotResolved: o token público não pertence a nenhum registro (deixa a
// requisição seguir; o handler responde 404 como sempre, sem revelar a política).
var ErrPortalNotResolved = errors.New("access: token público não resolvido")

// TenantResolver descobre o tenant dono de um token público.
type TenantResolver func(ctx context.Context, scope, token string) (uuid.UUID, error)

func writeDisabled(w http.ResponseWriter, r *http.Request, key string) {
	label := key
	if t, ok := Lookup(key); ok {
		label = t.Label
	}
	httpx.Problem(w, r, http.StatusForbidden, CodeModuleDisabled, "Função desligada",
		"A função «"+label+"» ("+key+") está desligada pela Central de controle desta empresa.",
		genapi.FieldError{Field: "toggle_id", Message: key})
}

func writeUnavailable(w http.ResponseWriter, r *http.Request, err error) {
	slog.ErrorContext(r.Context(), "access: política indisponível", "err", err)
	httpx.Problem(w, r, http.StatusServiceUnavailable, "policy_unavailable", "Serviço indisponível",
		"Não foi possível ler a política da Central de controle; tente novamente.")
}

// check avalia a regra para o tenant. Devolve o contexto com a política carregada.
// ok=false significa que a resposta (403/503) já foi escrita.
func (s *Service) check(w http.ResponseWriter, r *http.Request, tenantID uuid.UUID, rule Rule) (context.Context, bool) {
	ctx := r.Context()
	pol, err := s.Policy(ctx, tenantID)
	if err != nil {
		writeUnavailable(w, r, err)
		return ctx, false
	}
	if allowed, key := pol.Allows(rule); !allowed {
		writeDisabled(w, r, key)
		return ctx, false
	}
	return WithPolicy(ctx, tenantID, pol), true
}

// StrictMiddleware é o slot do strict server (recebe o operationId).
func (s *Service) StrictMiddleware() genapi.StrictMiddlewareFunc {
	return func(f genapi.StrictHandlerFunc, operationID string) genapi.StrictHandlerFunc {
		opID := normOp(operationID)
		_, gated := operationRules[opID]
		if !gated && opID != "queryDashboard" {
			return f // núcleo: não depende da política
		}
		return func(ctx context.Context, w http.ResponseWriter, r *http.Request, request any) (any, error) {
			p, ok := httpx.PrincipalFrom(ctx)
			if !ok {
				return f(ctx, w, r, request)
			}
			rule := OperationRule(operationID, request)
			if rule.IsZero() {
				return f(ctx, w, r, request)
			}
			nctx, ok := s.check(w, r, p.ActiveTenantID, rule)
			if !ok {
				return nil, nil // resposta já escrita
			}
			return f(nctx, w, r, request)
		}
	}
}

// OpsMiddleware protege /ops/*. Vai depois de Authenticate (precisa do Principal).
func (s *Service) OpsMiddleware() func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			p, ok := httpx.PrincipalFrom(r.Context())
			if !ok {
				next.ServeHTTP(w, r)
				return
			}
			rule := RuleForPath(r.Method, strings.TrimPrefix(r.URL.Path, "/v1"))
			if rule.IsZero() {
				next.ServeHTTP(w, r)
				return
			}
			ctx, ok := s.check(w, r, p.ActiveTenantID, rule)
			if !ok {
				return
			}
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// PublicMiddleware protege os portais públicos por token.
func (s *Service) PublicMiddleware(resolve TenantResolver) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			segs := strings.Split(strings.Trim(strings.TrimPrefix(r.URL.Path, "/v1/public/ext"), "/"), "/")
			if resolve == nil || len(segs) != 2 {
				next.ServeHTTP(w, r)
				return
			}
			tenantID, err := resolve(r.Context(), segs[0], segs[1])
			if errors.Is(err, ErrPortalNotResolved) {
				next.ServeHTTP(w, r)
				return
			}
			if err != nil {
				writeUnavailable(w, r, err)
				return
			}
			ctx, ok := s.check(w, r, tenantID, publicRule)
			if !ok {
				return
			}
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}
