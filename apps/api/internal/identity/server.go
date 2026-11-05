package identity

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"kxfleet/api/internal/catalog"
	"kxfleet/api/internal/checklist"
	genapi "kxfleet/api/internal/gen/api"
	"kxfleet/api/internal/platform/httpx"
)

// combinedHandlers compõe identity + catalog + checklist numa
// StrictServerInterface: os métodos concretos dos módulos (profundidade 1)
// sombreiam os stubs 501 de unimplementedStrict (profundidade 2, via
// Handlers) sem ambiguidade. Quando um módulo é nil, os forwarders abaixo
// devolvem errNotImplemented em vez de panicar no receiver nil.
type combinedHandlers struct {
	*Handlers
	*catalog.API
	cl *checklist.API
}

// NewMux monta o router completo da API (middlewares httpx + rotas strict
// da spec em /v1). cmd/api/main.go e os testes de integração usam este
// construtor. Handlers de módulos são opcionais — ausentes, as rotas caem
// no stub 501.
func NewMux(svc *Service, cat *catalog.API, cls ...*checklist.API) (http.Handler, error) {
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
	// RawBodyCache antes do validator: o payload_hash é recomputado sobre os
	// bytes crus do body (o kin-openapi lê e restaura o body para o decode).
	vr.Use(httpx.RawBodyCache, validator.Middleware, svc.Authenticate, svc.ReadRateLimit, svc.DeviceRateLimits)

	var cl *checklist.API
	if len(cls) > 0 {
		cl = cls[0]
	}
	var handlers genapi.StrictServerInterface = NewHandlers(svc)
	switch {
	case cat != nil && cl != nil:
		handlers = combinedHandlers{Handlers: NewHandlers(svc), API: cat, cl: cl}
	case cat != nil:
		handlers = combinedHandlers{Handlers: NewHandlers(svc), API: cat}
	case cl != nil:
		handlers = combinedHandlers{Handlers: NewHandlers(svc), cl: cl}
	}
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

// --- forwarders do módulo checklist (nil → 501, nunca panic) ----------------

func (c combinedHandlers) IngestSyncBatch(ctx context.Context, request genapi.IngestSyncBatchRequestObject) (genapi.IngestSyncBatchResponseObject, error) {
	if c.cl == nil {
		return nil, errNotImplemented
	}
	return c.cl.IngestSyncBatch(ctx, request)
}

func (c combinedHandlers) PresignPhotos(ctx context.Context, request genapi.PresignPhotosRequestObject) (genapi.PresignPhotosResponseObject, error) {
	if c.cl == nil {
		return nil, errNotImplemented
	}
	return c.cl.PresignPhotos(ctx, request)
}

func (c combinedHandlers) ConfirmPhotos(ctx context.Context, request genapi.ConfirmPhotosRequestObject) (genapi.ConfirmPhotosResponseObject, error) {
	if c.cl == nil {
		return nil, errNotImplemented
	}
	return c.cl.ConfirmPhotos(ctx, request)
}

func (c combinedHandlers) ListChecklists(ctx context.Context, request genapi.ListChecklistsRequestObject) (genapi.ListChecklistsResponseObject, error) {
	if c.cl == nil {
		return nil, errNotImplemented
	}
	return c.cl.ListChecklists(ctx, request)
}

func (c combinedHandlers) GetChecklist(ctx context.Context, request genapi.GetChecklistRequestObject) (genapi.GetChecklistResponseObject, error) {
	if c.cl == nil {
		return nil, errNotImplemented
	}
	return c.cl.GetChecklist(ctx, request)
}

func (c combinedHandlers) ListNonconformities(ctx context.Context, request genapi.ListNonconformitiesRequestObject) (genapi.ListNonconformitiesResponseObject, error) {
	if c.cl == nil {
		return nil, errNotImplemented
	}
	return c.cl.ListNonconformities(ctx, request)
}

func (c combinedHandlers) GetNonconformity(ctx context.Context, request genapi.GetNonconformityRequestObject) (genapi.GetNonconformityResponseObject, error) {
	if c.cl == nil {
		return nil, errNotImplemented
	}
	return c.cl.GetNonconformity(ctx, request)
}

func (c combinedHandlers) UpdateNonconformity(ctx context.Context, request genapi.UpdateNonconformityRequestObject) (genapi.UpdateNonconformityResponseObject, error) {
	if c.cl == nil {
		return nil, errNotImplemented
	}
	return c.cl.UpdateNonconformity(ctx, request)
}

func (c combinedHandlers) CreateWorkOrderFromNC(ctx context.Context, request genapi.CreateWorkOrderFromNCRequestObject) (genapi.CreateWorkOrderFromNCResponseObject, error) {
	if c.cl == nil {
		return nil, errNotImplemented
	}
	return c.cl.CreateWorkOrderFromNC(ctx, request)
}

// injectHTTPParts transporta request/writer originais aos handlers strict
// (Set-Cookie, IP de auditoria).
func injectHTTPParts(f genapi.StrictHandlerFunc, _ string) genapi.StrictHandlerFunc {
	return func(ctx context.Context, w http.ResponseWriter, r *http.Request, request any) (any, error) {
		return f(httpx.WithHTTPParts(ctx, httpx.HTTPParts{Request: r, Writer: w}), w, r, request)
	}
}
