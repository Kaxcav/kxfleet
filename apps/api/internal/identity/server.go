package identity

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	genapi "kxfleet/api/internal/gen/api"
	"kxfleet/api/internal/platform/httpx"
)

// NewMux monta o router completo da API (middlewares httpx + rotas strict
// da spec em /v1). cmd/api/main.go e os testes de integração usam este
// construtor — é o "montando tudo" da Etapa 3.
func NewMux(svc *Service) (http.Handler, error) {
	validator, err := httpx.NewRequestValidator()
	if err != nil {
		return nil, err
	}

	r := chi.NewRouter()
	r.Use(middleware.RealIP, middleware.RequestID, middleware.Recoverer, httpx.Logger, httpx.CORS(svc.cfg.WebOrigin))

	r.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
	})

	vr := chi.NewRouter()
	vr.Use(validator.Middleware, svc.Authenticate, svc.ReadRateLimit)

	handlers := NewHandlers(svc)
	strict := genapi.NewStrictHandlerWithOptions(handlers, []genapi.StrictMiddlewareFunc{injectHTTPParts},
		genapi.StrictHTTPServerOptions{
			RequestErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, err error) {
				httpx.BadRequest(w, r, httpx.CodeValidationFailed, err.Error())
			},
			ResponseErrorHandlerFunc: func(w http.ResponseWriter, r *http.Request, err error) {
				if errors.Is(err, errNotImplemented) {
					httpx.NotImplemented(w, r)
					return
				}
				slog.ErrorContext(r.Context(), "handler error", "err", err,
					"trace_id", middleware.GetReqID(r.Context()))
				httpx.Internal(w, r)
			},
		})
	genapi.HandlerWithOptions(strict, genapi.ChiServerOptions{BaseRouter: vr})
	r.Mount("/v1", vr)

	return r, nil
}

// injectHTTPParts transporta request/writer originais aos handlers strict
// (Set-Cookie, IP de auditoria).
func injectHTTPParts(f genapi.StrictHandlerFunc, _ string) genapi.StrictHandlerFunc {
	return func(ctx context.Context, w http.ResponseWriter, r *http.Request, request any) (any, error) {
		return f(httpx.WithHTTPParts(ctx, httpx.HTTPParts{Request: r, Writer: w}), w, r, request)
	}
}
