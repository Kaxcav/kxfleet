package identity

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"kxfleet/api/internal/access"
	"kxfleet/api/internal/catalog"
	"kxfleet/api/internal/checklist"
	"kxfleet/api/internal/demo"
	genapi "kxfleet/api/internal/gen/api"
	"kxfleet/api/internal/metrics"
	"kxfleet/api/internal/notifications"
	"kxfleet/api/internal/ops"
	"kxfleet/api/internal/platform/httpx"
	"kxfleet/api/internal/platform/observability"
)

// MuxDeps agrupa os módulos montados no router (Etapa 6: metrics,
// notifications, stream SSE fora do strict e readyz operacional; Etapa 7:
// demo seed/injetor; Fase 2: ops paridade Rabbot v3+).
// Handlers ausentes (nil) caem no stub 501; Stream/Readyz nil não montam rota.
type MuxDeps struct {
	Catalog       *catalog.API
	Checklist     *checklist.API
	Metrics       *metrics.API
	Notifications *notifications.API
	Demo          *demo.API
	Ops           *ops.API
	// Access: Central de controle (rotas access* + portões das chaves). nil = sem
	// central: rotas access* caem no 501 e nenhum portão é montado (tudo ligado).
	Access *access.API
	// FormLinks: formulário por link (terceiro responde sem usuário). nil = sem as rotas.
	FormLinks *checklist.FormLinkAPI
	Stream    http.Handler // SSE /v1/stream (fora do strict: resposta é fluxo)
	Readyz    http.Handler // GET /readyz (operacional, sem auth)
}

// combinedHandlers compõe identity + catalog + checklist + metrics +
// notifications + demo numa StrictServerInterface: os métodos concretos dos
// módulos (profundidade 1) sombreiam os stubs 501 de unimplementedStrict
// (profundidade 2, via Handlers) sem ambiguidade. checklist/metrics/
// notifications/demo ficam em campos nomeados com forwarders nil → 501 (um
// receiver embutido nil panicaria na chamada promovida).
type combinedHandlers struct {
	*Handlers
	*catalog.API
	cl *checklist.API
	m  *metrics.API
	n  *notifications.API
	d  *demo.API
	ac *access.API
}

// NewMux monta o router completo da API (middlewares httpx + rotas strict
// da spec em /v1 + /stream SSE e /readyz fora do strict). cmd/api/main.go e
// os testes de integração usam este construtor.
func NewMux(svc *Service, d MuxDeps) (http.Handler, error) {
	validator, err := httpx.NewRequestValidator()
	if err != nil {
		return nil, err
	}

	r := chi.NewRouter()
	r.Use(httpx.RealIP(svc.cfg.TrustedProxies), middleware.RequestID, middleware.Recoverer,
		observability.CapturePanics, httpx.Logger, httpx.CORS(svc.cfg.WebOrigin))

	r.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
	})
	if d.Readyz != nil {
		r.Get("/readyz", d.Readyz.ServeHTTP)
	}
	// SSE fora do strict (o strict handler não suporta resposta em fluxo).
	// Registrada ANTES do Mount: a rota explícita vence o wildcard /v1/*.
	// O auth aceita ?tenant= porque EventSource não envia headers (Parte 3.4).
	if d.Stream != nil {
		r.With(validator.Middleware, svc.Authenticate, svc.ReadRateLimit).
			Get("/v1/stream", d.Stream.ServeHTTP)
	}

	v1 := chi.NewRouter()
	if d.Ops != nil {
		d.Ops.SetSessionInvalidator(svc)
		if svc.redis != nil {
			// limites da rota pública por IP e por token + trava de código errado (como o formulário por link)
			d.Ops.SetPortalProtection(ops.PortalProtection{Limiter: svc.limiter, Attempts: ops.NewPortalAttemptGuard(svc.redis)})
		}
		// o limite por IP vem antes do portão: o portão consulta o banco a cada pedido
		public := []func(http.Handler) http.Handler{d.Ops.PublicIPLimit()}
		opsChain := []func(http.Handler) http.Handler{svc.Authenticate, svc.ReadRateLimit}
		if d.Access != nil {
			// portões da Central de controle: portais por token e rotas /ops por padrão de rota
			public = append(public, d.Access.Service().PublicMiddleware(d.Ops.PortalTenant))
			opsChain = append(opsChain, d.Access.Service().OpsMiddleware())
		}
		v1.With(public...).Mount("/public/ext", d.Ops.PublicRoutes())
		v1.With(opsChain...).Mount("/ops", d.Ops.Routes())
	}

	if d.FormLinks != nil {
		// admin/gestor criam, listam e cancelam links (autenticado; a chave saida.portais_externos
		// é aplicada no serviço, e cancelar nunca é bloqueado)
		formAdmin := []func(http.Handler) http.Handler{svc.Authenticate, svc.ReadRateLimit}
		v1.With(formAdmin...).Mount("/ops/forms", d.FormLinks.TemplateLinkRoutes())
		v1.With(formAdmin...).Mount("/ops/form-links", d.FormLinks.LinkRoutes())
		// terceiro: sem sessão, tudo por token (limites por IP e por token nas próprias rotas)
		v1.Mount("/public/forms", d.FormLinks.PublicRoutes())
	}

	vr := chi.NewRouter()
	// RawBodyCache antes do validator: o payload_hash é recomputado sobre os
	// bytes crus do body (o kin-openapi lê e restaura o body para o decode).
	vr.Use(httpx.RawBodyCache, validator.Middleware, svc.Authenticate, svc.ReadRateLimit, svc.DeviceRateLimits)

	handlers := combinedHandlers{
		Handlers: NewHandlers(svc), API: d.Catalog,
		cl: d.Checklist, m: d.Metrics, n: d.Notifications, d: d.Demo, ac: d.Access,
	}
	strictMiddlewares := []genapi.StrictMiddlewareFunc{injectHTTPParts}
	if d.Access != nil {
		// portão das rotas do OpenAPI por operationId (chaves da Central de controle)
		strictMiddlewares = append(strictMiddlewares, d.Access.Service().StrictMiddleware())
	}
	strict := genapi.NewStrictHandlerWithOptions(handlers, strictMiddlewares,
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
				observability.CaptureError(err)
				httpx.Internal(w, r)
			},
		})
	genapi.HandlerWithOptions(strict, genapi.ChiServerOptions{BaseRouter: vr})
	v1.Mount("/", vr)
	r.Mount("/v1", v1)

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

func (c combinedHandlers) GetChecklistSeries(ctx context.Context, request genapi.GetChecklistSeriesRequestObject) (genapi.GetChecklistSeriesResponseObject, error) {
	if c.cl == nil {
		return nil, errNotImplemented
	}
	return c.cl.GetChecklistSeries(ctx, request)
}

func (c combinedHandlers) GetChecklist(ctx context.Context, request genapi.GetChecklistRequestObject) (genapi.GetChecklistResponseObject, error) {
	if c.cl == nil {
		return nil, errNotImplemented
	}
	return c.cl.GetChecklist(ctx, request)
}

func (c combinedHandlers) GetChecklistPDF(ctx context.Context, request genapi.GetChecklistPDFRequestObject) (genapi.GetChecklistPDFResponseObject, error) {
	if c.cl == nil {
		return nil, errNotImplemented
	}
	return c.cl.GetChecklistPDF(ctx, request)
}

func (c combinedHandlers) ExportChecklistsXLSX(ctx context.Context, request genapi.ExportChecklistsXLSXRequestObject) (genapi.ExportChecklistsXLSXResponseObject, error) {
	if c.cl == nil {
		return nil, errNotImplemented
	}
	return c.cl.ExportChecklistsXLSX(ctx, request)
}

func (c combinedHandlers) ExportChecklistsCSV(ctx context.Context, request genapi.ExportChecklistsCSVRequestObject) (genapi.ExportChecklistsCSVResponseObject, error) {
	if c.cl == nil {
		return nil, errNotImplemented
	}
	return c.cl.ExportChecklistsCSV(ctx, request)
}

func (c combinedHandlers) RevealConfidentialItem(ctx context.Context, request genapi.RevealConfidentialItemRequestObject) (genapi.RevealConfidentialItemResponseObject, error) {
	if c.cl == nil {
		return nil, errNotImplemented
	}
	return c.cl.RevealConfidentialItem(ctx, request)
}

func (c combinedHandlers) ListChecklistReveals(ctx context.Context, request genapi.ListChecklistRevealsRequestObject) (genapi.ListChecklistRevealsResponseObject, error) {
	if c.cl == nil {
		return nil, errNotImplemented
	}
	return c.cl.ListChecklistReveals(ctx, request)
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

// --- forwarders do módulo metrics (nil → 501) --------------------------------

func (c combinedHandlers) GetToday(ctx context.Context, request genapi.GetTodayRequestObject) (genapi.GetTodayResponseObject, error) {
	if c.m == nil {
		return nil, errNotImplemented
	}
	return c.m.GetToday(ctx, request)
}

func (c combinedHandlers) QueryDashboard(ctx context.Context, request genapi.QueryDashboardRequestObject) (genapi.QueryDashboardResponseObject, error) {
	if c.m == nil {
		return nil, errNotImplemented
	}
	return c.m.QueryDashboard(ctx, request)
}

func (c combinedHandlers) ListAlertRules(ctx context.Context, request genapi.ListAlertRulesRequestObject) (genapi.ListAlertRulesResponseObject, error) {
	if c.m == nil {
		return nil, errNotImplemented
	}
	return c.m.ListAlertRules(ctx, request)
}

func (c combinedHandlers) CreateAlertRule(ctx context.Context, request genapi.CreateAlertRuleRequestObject) (genapi.CreateAlertRuleResponseObject, error) {
	if c.m == nil {
		return nil, errNotImplemented
	}
	return c.m.CreateAlertRule(ctx, request)
}

func (c combinedHandlers) GetAlertRule(ctx context.Context, request genapi.GetAlertRuleRequestObject) (genapi.GetAlertRuleResponseObject, error) {
	if c.m == nil {
		return nil, errNotImplemented
	}
	return c.m.GetAlertRule(ctx, request)
}

func (c combinedHandlers) UpdateAlertRule(ctx context.Context, request genapi.UpdateAlertRuleRequestObject) (genapi.UpdateAlertRuleResponseObject, error) {
	if c.m == nil {
		return nil, errNotImplemented
	}
	return c.m.UpdateAlertRule(ctx, request)
}

func (c combinedHandlers) DeleteAlertRule(ctx context.Context, request genapi.DeleteAlertRuleRequestObject) (genapi.DeleteAlertRuleResponseObject, error) {
	if c.m == nil {
		return nil, errNotImplemented
	}
	return c.m.DeleteAlertRule(ctx, request)
}

func (c combinedHandlers) ListAlerts(ctx context.Context, request genapi.ListAlertsRequestObject) (genapi.ListAlertsResponseObject, error) {
	if c.m == nil {
		return nil, errNotImplemented
	}
	return c.m.ListAlerts(ctx, request)
}

func (c combinedHandlers) AckAlert(ctx context.Context, request genapi.AckAlertRequestObject) (genapi.AckAlertResponseObject, error) {
	if c.m == nil {
		return nil, errNotImplemented
	}
	return c.m.AckAlert(ctx, request)
}

func (c combinedHandlers) ResolveAlert(ctx context.Context, request genapi.ResolveAlertRequestObject) (genapi.ResolveAlertResponseObject, error) {
	if c.m == nil {
		return nil, errNotImplemented
	}
	return c.m.ResolveAlert(ctx, request)
}

func (c combinedHandlers) GetVehicleHealth(ctx context.Context, request genapi.GetVehicleHealthRequestObject) (genapi.GetVehicleHealthResponseObject, error) {
	if c.m == nil {
		return nil, errNotImplemented
	}
	return c.m.GetVehicleHealth(ctx, request)
}

func (c combinedHandlers) GetVehicleTimeline(ctx context.Context, request genapi.GetVehicleTimelineRequestObject) (genapi.GetVehicleTimelineResponseObject, error) {
	if c.m == nil {
		return nil, errNotImplemented
	}
	return c.m.GetVehicleTimeline(ctx, request)
}

func (c combinedHandlers) IngestRUM(ctx context.Context, request genapi.IngestRUMRequestObject) (genapi.IngestRUMResponseObject, error) {
	if c.m == nil {
		return nil, errNotImplemented
	}
	return c.m.IngestRUM(ctx, request)
}

// Stream no strict é inalcançável: a rota real /v1/stream é montada fora do
// strict (MuxDeps.Stream). Se alguém montar sem Stream, cai aqui → 501.
func (c combinedHandlers) Stream(context.Context, genapi.StreamRequestObject) (genapi.StreamResponseObject, error) {
	return nil, errNotImplemented
}

// --- forwarders do módulo notifications (nil → 501) --------------------------

func (c combinedHandlers) ListNotifications(ctx context.Context, request genapi.ListNotificationsRequestObject) (genapi.ListNotificationsResponseObject, error) {
	if c.n == nil {
		return nil, errNotImplemented
	}
	return c.n.ListNotifications(ctx, request)
}

func (c combinedHandlers) MarkNotificationRead(ctx context.Context, request genapi.MarkNotificationReadRequestObject) (genapi.MarkNotificationReadResponseObject, error) {
	if c.n == nil {
		return nil, errNotImplemented
	}
	return c.n.MarkNotificationRead(ctx, request)
}

// --- forwarders do módulo demo (nil → 501) ------------------------------------

func (c combinedHandlers) DemoSeed(ctx context.Context, request genapi.DemoSeedRequestObject) (genapi.DemoSeedResponseObject, error) {
	if c.d == nil {
		return nil, errNotImplemented
	}
	return c.d.DemoSeed(ctx, request)
}

func (c combinedHandlers) DemoLive(ctx context.Context, request genapi.DemoLiveRequestObject) (genapi.DemoLiveResponseObject, error) {
	if c.d == nil {
		return nil, errNotImplemented
	}
	return c.d.DemoLive(ctx, request)
}

// --- forwarders do módulo access (nil → 501) ---

// injectHTTPParts transporta request/writer originais aos handlers strict
// (Set-Cookie, IP de auditoria).
func injectHTTPParts(f genapi.StrictHandlerFunc, _ string) genapi.StrictHandlerFunc {
	return func(ctx context.Context, w http.ResponseWriter, r *http.Request, request any) (any, error) {
		return f(httpx.WithHTTPParts(ctx, httpx.HTTPParts{Request: r, Writer: w}), w, r, request)
	}
}

func (c combinedHandlers) GetAccessCatalog(ctx context.Context, request genapi.GetAccessCatalogRequestObject) (genapi.GetAccessCatalogResponseObject, error) {
	if c.ac == nil {
		return nil, errNotImplemented
	}
	return c.ac.GetAccessCatalog(ctx, request)
}

func (c combinedHandlers) GetMyAccess(ctx context.Context, request genapi.GetMyAccessRequestObject) (genapi.GetMyAccessResponseObject, error) {
	if c.ac == nil {
		return nil, errNotImplemented
	}
	return c.ac.GetMyAccess(ctx, request)
}

func (c combinedHandlers) GetAccessPolicy(ctx context.Context, request genapi.GetAccessPolicyRequestObject) (genapi.GetAccessPolicyResponseObject, error) {
	if c.ac == nil {
		return nil, errNotImplemented
	}
	return c.ac.GetAccessPolicy(ctx, request)
}

func (c combinedHandlers) PutAccessPolicyDraft(ctx context.Context, request genapi.PutAccessPolicyDraftRequestObject) (genapi.PutAccessPolicyDraftResponseObject, error) {
	if c.ac == nil {
		return nil, errNotImplemented
	}
	return c.ac.PutAccessPolicyDraft(ctx, request)
}

func (c combinedHandlers) DeleteAccessPolicyDraft(ctx context.Context, request genapi.DeleteAccessPolicyDraftRequestObject) (genapi.DeleteAccessPolicyDraftResponseObject, error) {
	if c.ac == nil {
		return nil, errNotImplemented
	}
	return c.ac.DeleteAccessPolicyDraft(ctx, request)
}

func (c combinedHandlers) PublishAccessPolicyDraft(ctx context.Context, request genapi.PublishAccessPolicyDraftRequestObject) (genapi.PublishAccessPolicyDraftResponseObject, error) {
	if c.ac == nil {
		return nil, errNotImplemented
	}
	return c.ac.PublishAccessPolicyDraft(ctx, request)
}

func (c combinedHandlers) ListAccessPolicyVersions(ctx context.Context, request genapi.ListAccessPolicyVersionsRequestObject) (genapi.ListAccessPolicyVersionsResponseObject, error) {
	if c.ac == nil {
		return nil, errNotImplemented
	}
	return c.ac.ListAccessPolicyVersions(ctx, request)
}

func (c combinedHandlers) GetAccessPolicyVersion(ctx context.Context, request genapi.GetAccessPolicyVersionRequestObject) (genapi.GetAccessPolicyVersionResponseObject, error) {
	if c.ac == nil {
		return nil, errNotImplemented
	}
	return c.ac.GetAccessPolicyVersion(ctx, request)
}

func (c combinedHandlers) RestoreAccessPolicyVersion(ctx context.Context, request genapi.RestoreAccessPolicyVersionRequestObject) (genapi.RestoreAccessPolicyVersionResponseObject, error) {
	if c.ac == nil {
		return nil, errNotImplemented
	}
	return c.ac.RestoreAccessPolicyVersion(ctx, request)
}
