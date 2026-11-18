package ops

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"kxfleet/api/internal/access"
	"kxfleet/api/internal/platform/httpx"
)

type API struct {
	svc    *Service
	portal PortalProtection // limites da rota pública /public/ext (portal_http.go)
}

func NewAPI(svc *Service) *API { return &API{svc: svc} }

// PortalTenant resolve o tenant dono do token de um portal público (usado pelo
// portão da Central de controle, que precisa do tenant antes do handler).
// Token desconhecido/escopo inválido → access.ErrPortalNotResolved.
func (a *API) PortalTenant(ctx context.Context, scope, token string) (uuid.UUID, error) {
	return a.svc.ResolvePortalTenant(ctx, scope, token)
}

func (a *API) Routes() http.Handler {
	r := chi.NewRouter()
	// quem pode: papel mínimo por rota (roleguard.go); o que está ligado: portão da Central
	r.Use(roleGuard)
	r.Get("/boards", a.listBoards)
	r.Get("/boards/settings", a.getBoardSettings)
	r.Put("/boards/settings", a.putBoardSettings)
	r.Post("/boards/{boardId}/cards/{cardId}/move", a.moveCard)
	r.Post("/boards/{boardId}/cards/{cardId}/comments", a.addCardComment)
	r.Get("/service-orders", a.listServiceOrders)
	r.Post("/service-orders", a.createServiceOrder)
	r.Get("/service-orders/{id}", a.getServiceOrder)
	r.Patch("/service-orders/{id}", a.updateServiceOrder)
	r.Post("/service-orders/{id}/cancel", a.cancelServiceOrder)
	r.Post("/service-orders/{id}/link-decision", a.decideServiceOrderLink)
	r.Post("/service-orders/{id}/appointments", a.addServiceOrderAppointment)
	r.Patch("/service-order-appointments/{id}", a.updateServiceOrderAppointment)
	r.Post("/service-centers", a.createServiceCenter)
	r.Post("/service-orders/{id}/step", a.advanceServiceOrder)
	r.Get("/preventive", a.listPreventive)
	r.Post("/preventive/plans", a.createPreventivePlan)
	r.Post("/preventive/calculators/{id}/execute", a.executeCalculator)
	r.Get("/parts", a.listParts)
	r.Post("/parts-catalog", a.createPartCatalogItem)
	r.Post("/parts/requests", a.createPartRequest)
	r.Get("/stock", a.listStock)
	r.Post("/stock-items", a.createStockItem)
	r.Post("/stock/print-labels", a.printStockLabels)
	r.Post("/stock/replenishment", a.generateReplenishment)
	r.Get("/acquisitions", a.listAcquisitions)
	r.Post("/acquisitions", a.createAcquisition)
	r.Get("/acquisitions/{id}/best-mix", a.getBestMix)
	r.Post("/acquisitions/{id}/items", a.addAcquisitionItem)
	r.Post("/acquisitions/{id}/chats", a.addAcquisitionChat)
	r.Get("/acquisitions/{id}/invites", a.listAcquisitionInvites)
	r.Post("/acquisitions/{id}/invites", a.createAcquisitionInvite)
	r.Post("/acquisition-invites/{id}/revoke", a.revokeAcquisitionInvite)
	r.Post("/acquisitions/{id}/phase", a.advanceAcquisitionPhase)
	r.Post("/acquisitions/{id}/quotes", a.submitSupplierQuote)
	r.Post("/budgets", a.createBudget)
	r.Post("/budgets/{id}/status", a.setBudgetStatus)
	r.Get("/budget-2fa", a.getBudget2FAStatus)
	r.Post("/budget-2fa/enroll", a.enrollBudget2FA)
	r.Post("/budget-2fa/activate", a.activateBudget2FA)
	r.Post("/budget-2fa/disable", a.disableBudget2FA)
	r.Post("/portals/revoke", a.revokePortalToken)
	r.Get("/robots", a.listRobots)
	r.Post("/robots", a.createRobot)
	r.Post("/robots/{id}/execute", a.executeRobot)
	r.Post("/robots/{id}/toggle", a.toggleRobot)
	r.Get("/financial/invoices", a.listFinancialInvoices)
	r.Post("/financial/invoices", a.createFinancialInvoice)
	r.Post("/financial/invoices/{id}/reconcile", a.reconcileInvoice)
	r.Get("/org", a.listOrg)
	r.Post("/org/companies", a.createCompany)
	r.Post("/org/departments", a.createDepartment)
	r.Post("/org/sectors", a.createSector)
	r.Get("/registries", a.listRegistries)
	r.Post("/custom-fields", a.createCustomField)
	r.Post("/drivers", a.createDriver)
	r.Post("/comm-templates", a.createCommTemplate)
	r.Post("/comm-templates/{id}/send", a.sendCommTemplate)
	r.Post("/upload-jobs/import", a.importUpload)
	r.Get("/upload-jobs/template", a.importTemplate)
	r.Get("/ml-models", a.listMLModels)
	r.Post("/ml-models", a.createMLModel)
	r.Post("/ml-models/{id}/analyze", a.analyzeVisualModel)
	r.Post("/bi/nlq", a.answerNLQ)
	r.Post("/vision/checklists/{checklistId}/analyze", a.analyzeChecklistVision)
	r.Get("/vision/checklists/{checklistId}", a.listVisionDetections)
	r.Post("/vision/detections/{id}/review", a.reviewVisionDetection)
	r.Get("/distributors", a.listDistributors)
	r.Post("/distributors", a.createDistributor)
	r.Post("/bi/aggregate", a.aggregateBi)
	// cada área registra as suas rotas no próprio arquivo routes_<área>.go
	a.registerWorkshopRoutes(r)
	a.registerBoardRoutes(r)
	a.registerRobotRoutes(r)
	a.registerStockRoutes(r)
	a.registerAcquisitionRoutes(r)
	a.registerPreventiveRoutes(r)
	a.registerSetupRoutes(r)
	a.registerIntegrationRoutes(r)
	a.registerFinanceRoutes(r)
	return r
}

func (a *API) PublicRoutes() http.Handler {
	r := chi.NewRouter()
	r.Use(portalHeaders, a.PublicIPLimit())
	r.Route("/{scope}/{token}", func(r chi.Router) {
		r.Use(a.portalLimit("token", portalTokenLimit, time.Minute, portalTokenKey))
		r.Get("/", a.getExternalPortal)
		r.Post("/", a.submitExternalPortal)
		// sub-rotas do portal da oficina (herdam os limites por IP e por token)
		a.registerWorkshopPublicRoutes(r)
	})
	return r
}

func opsPrincipal(w http.ResponseWriter, r *http.Request) (httpx.Principal, bool) {
	p, ok := httpx.PrincipalFrom(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "autenticação necessária"})
		return httpx.Principal{}, false
	}
	return p, true
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func writeServiceError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, ErrNotFound):
		writeError(w, http.StatusNotFound, err.Error())
	case errors.Is(err, ErrValidation):
		var fe friendlyError
		if errors.As(err, &fe) {
			writeError(w, http.StatusBadRequest, fe.msg) // já em português simples
			return
		}
		writeError(w, http.StatusBadRequest, err.Error())
	case errors.Is(err, access.ErrUnavailable):
		writeError(w, http.StatusServiceUnavailable, "política da Central de controle indisponível")
	default:
		writeError(w, http.StatusInternalServerError, "ops: erro interno")
	}
}

func decodeJSON(w http.ResponseWriter, r *http.Request, target any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 2<<20)
	decoder := json.NewDecoder(r.Body)
	if err := decoder.Decode(target); err != nil {
		writeError(w, http.StatusBadRequest, "ops: JSON inválido")
		return false
	}
	if err := decoder.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		writeError(w, http.StatusBadRequest, "ops: corpo deve conter um único objeto JSON")
		return false
	}
	return true
}

func validationError(format string, args ...any) error {
	return fmt.Errorf("%w: %s", ErrValidation, fmt.Sprintf(format, args...))
}

func (a *API) listBoards(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	boards, offenders, err := a.svc.ListKanban(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": boards, "offenders": offenders})
}

func (a *API) moveCard(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var request struct {
		ColumnID string `json:"column_id"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	card, err := a.svc.MoveCard(r.Context(), p.Scope, chi.URLParam(r, "cardId"), request.ColumnID)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, card)
}

func (a *API) addCardComment(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var request struct {
		Body string `json:"body"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	comment, err := a.svc.AddCardComment(r.Context(), p.Scope, chi.URLParam(r, "cardId"), request.Body)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, comment)
}

func (a *API) listServiceOrders(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	orders, centers, err := a.svc.ListServiceOrders(r.Context(), p.Scope, ParseServiceOrderFilter(r.URL.Query()))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": orders, "service_centers": centers})
}

func (a *API) createServiceOrder(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in struct {
		ServiceOrderItem
		Appointments []AppointmentInput `json:"appointments"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreateServiceOrderWithAppointments(r.Context(), p.Scope, in.ServiceOrderItem, in.Appointments)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) getServiceOrder(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	out, err := a.svc.GetServiceOrderDetail(r.Context(), p.Scope, chi.URLParam(r, "id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) updateServiceOrder(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var patch map[string]json.RawMessage
	if !decodeJSON(w, r, &patch) {
		return
	}
	out, err := a.svc.UpdateServiceOrder(r.Context(), p.Scope, chi.URLParam(r, "id"), patch)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) cancelServiceOrder(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var request struct {
		Reason string `json:"reason"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	out, err := a.svc.CancelServiceOrder(r.Context(), p.Scope, chi.URLParam(r, "id"), request.Reason)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) decideServiceOrderLink(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var request struct {
		Action string `json:"action"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	out, err := a.svc.DecideServiceOrderLink(r.Context(), p.Scope, chi.URLParam(r, "id"), request.Action)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) addServiceOrderAppointment(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in AppointmentInput
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.AddServiceOrderAppointment(r.Context(), p.Scope, chi.URLParam(r, "id"), in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) updateServiceOrderAppointment(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var patch map[string]json.RawMessage
	if !decodeJSON(w, r, &patch) {
		return
	}
	out, err := a.svc.UpdateAppointment(r.Context(), p.Scope, chi.URLParam(r, "id"), patch)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) getBoardSettings(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	out, err := a.svc.GetBoardSettings(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"settings": out})
}

func (a *API) putBoardSettings(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var request struct {
		Settings []StepSettingInput `json:"settings"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	out, err := a.svc.PutBoardSettings(r.Context(), p.Scope, request.Settings)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"settings": out})
}

func (a *API) createServiceCenter(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in ServiceCenter
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreateServiceCenter(r.Context(), p.Scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) advanceServiceOrder(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var request struct {
		Step string `json:"step"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	out, err := a.svc.AdvanceServiceOrder(r.Context(), p.Scope, chi.URLParam(r, "id"), request.Step)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) listPreventive(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	plans, calculators, ruler, err := a.svc.ListPreventive(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"plans": plans, "calculators": calculators, "ruler": ruler})
}

func (a *API) createPreventivePlan(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in PreventivePlan
	if !decodeJSON(w, r, &in) {
		return
	}
	plan, err := a.svc.CreatePreventivePlan(r.Context(), p.Scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, plan)
}

func (a *API) executeCalculator(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	id := chi.URLParam(r, "id")
	out, err := a.svc.ExecuteCalculator(r.Context(), p.Scope, id)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) listParts(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	catalog, requests, err := a.svc.ListParts(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"catalog": catalog, "requests": requests})
}

func (a *API) createPartRequest(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in PartRequestItem
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreatePartRequest(r.Context(), p.Scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) createPartCatalogItem(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in PartCatalogItem
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreatePartCatalogItem(r.Context(), p.Scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) listStock(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	items, movements, err := a.svc.ListStock(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "movements": movements})
}

func (a *API) createStockItem(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in StockInventoryItem
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreateStockItem(r.Context(), p.Scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) printStockLabels(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var request struct {
		ItemIDs []string `json:"item_ids"`
		Format  string   `json:"format"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	result, err := a.svc.PrintStockLabels(r.Context(), p.Scope, request.ItemIDs, request.Format)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (a *API) generateReplenishment(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var request struct {
		UnitID string `json:"unit_id"`
	}
	if r.Body != nil && r.Body != http.NoBody && r.ContentLength != 0 {
		if !decodeJSON(w, r, &request) {
			return
		}
	}
	acquisition, err := a.svc.GenerateReplenishment(r.Context(), p.Scope, request.UnitID)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, acquisition)
}

func (a *API) listAcquisitions(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	acquisitions, err := a.svc.ListAcquisitions(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	budgets, err := a.svc.ListBudgets(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	distributors, err := a.svc.ListDistributors(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"acquisitions": acquisitions, "budgets": budgets, "distributors": distributors})
}

func (a *API) createAcquisition(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in AcquisitionOrder
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreateAcquisition(r.Context(), p.Scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) addAcquisitionItem(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in AcquisitionItem
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.AddAcquisitionItem(r.Context(), p.Scope, chi.URLParam(r, "id"), in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) addAcquisitionChat(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var request struct {
		Channel string `json:"channel"`
		Author  string `json:"author"`
		Message string `json:"message"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	out, err := a.svc.AddAcquisitionChat(r.Context(), p.Scope, chi.URLParam(r, "id"), request.Channel, request.Author, request.Message)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) listAcquisitionInvites(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	items, err := a.svc.ListAcquisitionInvites(r.Context(), p.Scope, chi.URLParam(r, "id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (a *API) createAcquisitionInvite(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in AcquisitionInvite
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreateAcquisitionInvite(r.Context(), p.Scope, chi.URLParam(r, "id"), in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) revokeAcquisitionInvite(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	out, err := a.svc.RevokeAcquisitionInvite(r.Context(), p.Scope, chi.URLParam(r, "id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) getBestMix(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	result, err := a.svc.GetBestMix(r.Context(), p.Scope, chi.URLParam(r, "id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (a *API) advanceAcquisitionPhase(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var request struct {
		Phase string `json:"phase"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	out, err := a.svc.AdvanceAcquisitionPhase(r.Context(), p.Scope, chi.URLParam(r, "id"), request.Phase)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) submitSupplierQuote(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var quote AcquisitionQuoteCell
	if !decodeJSON(w, r, &quote) {
		return
	}
	out, err := a.svc.SubmitSupplierQuote(r.Context(), p.Scope, chi.URLParam(r, "id"), quote)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) createBudget(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var request struct {
		BudgetApproval
		ServiceOrderID string `json:"service_order_id"`
		VehicleID      string `json:"vehicle_id"`
		WorkshopID     string `json:"workshop_id"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	out, err := a.svc.CreateBudget(r.Context(), p.Scope, request.BudgetApproval, request.ServiceOrderID, request.VehicleID, request.WorkshopID)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) setBudgetStatus(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var request struct {
		Status string `json:"status"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	out, err := a.svc.SetBudgetStatus(r.Context(), p.Scope, chi.URLParam(r, "id"), request.Status)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) revokePortalToken(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in struct {
		Kind string `json:"kind"`
		ID   string `json:"id"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	if err := a.svc.RevokePortalToken(r.Context(), p.Scope, in.Kind, in.ID); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (a *API) enrollBudget2FA(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	secret, uri, err := a.svc.EnrollBudget2FA(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{
		"secret":      secret,
		"otpauth_uri": uri,
	})
}

func (a *API) activateBudget2FA(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in struct {
		Code string `json:"code"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	if err := a.svc.ActivateBudget2FA(r.Context(), p.Scope, in.Code); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (a *API) getBudget2FAStatus(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	enabled, activatedAt, err := a.svc.Budget2FAStatus(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	var activatedAtStr *string
	if activatedAt != nil {
		formatted := activatedAt.UTC().Format(time.RFC3339)
		activatedAtStr = &formatted
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"enabled":      enabled,
		"activated_at": activatedAtStr,
	})
}

func (a *API) disableBudget2FA(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	if err := a.svc.DisableBudget2FA(r.Context(), p.Scope); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (a *API) listRobots(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	items, err := a.svc.ListRobots(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (a *API) createRobot(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in AutomationRobot
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreateRobot(r.Context(), p.Scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) executeRobot(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	result, err := a.svc.ExecuteRobot(r.Context(), p.Scope, chi.URLParam(r, "id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (a *API) toggleRobot(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	out, err := a.svc.ToggleRobot(r.Context(), p.Scope, chi.URLParam(r, "id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) listFinancialInvoices(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	items, err := a.svc.ListFinancialInvoices(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (a *API) createFinancialInvoice(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in FinancialInvoice
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreateFinancialInvoice(r.Context(), p.Scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) reconcileInvoice(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var request struct {
		Action string `json:"action"`
		Note   string `json:"note"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	invoice, err := a.svc.ReconcileInvoice(r.Context(), p.Scope, chi.URLParam(r, "id"), request.Action)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, invoice)
}

func (a *API) listOrg(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	companies, err := a.svc.ListCompanies(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	departments, err := a.svc.ListDepartments(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	sectors, err := a.svc.ListSectors(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"companies": companies, "departments": departments, "sectors": sectors})
}

func (a *API) createCompany(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in Company
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreateCompany(r.Context(), p.Scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) createDepartment(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in Department
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreateDepartment(r.Context(), p.Scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) createSector(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in Sector
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreateSector(r.Context(), p.Scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) listRegistries(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	customFields, err := a.svc.ListCustomFields(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	mlModels, err := a.svc.ListMLModels(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	drivers, err := a.svc.ListDrivers(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	templates, err := a.svc.ListCommTemplates(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	uploads, err := a.svc.ListUploadJobs(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	distributors, err := a.svc.ListDistributors(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	_, serviceCenters, err := a.svc.ListMaintenance(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"drivers": drivers, "service_centers": serviceCenters, "distributors": distributors,
		"custom_fields": customFields, "comm_templates": templates,
		"uploads": uploads, "ml_models": mlModels,
	})
}

func (a *API) createCustomField(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in CustomFieldDef
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreateCustomField(r.Context(), p.Scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) createDriver(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var request struct {
		DriverRecord
		UnitID string `json:"unit_id"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	out, err := a.svc.CreateDriver(r.Context(), p.Scope, request.DriverRecord, request.UnitID)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) createCommTemplate(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in CommTemplate
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreateCommTemplate(r.Context(), p.Scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) sendCommTemplate(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in struct {
		To        string            `json:"to"`
		Variables map[string]string `json:"variables"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	if err := a.svc.SendCommTemplate(r.Context(), p.Scope, chi.URLParam(r, "id"), in.To, in.Variables); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (a *API) listMLModels(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	items, err := a.svc.ListMLModels(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	categories, err := a.svc.ListNCCategories(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "categories": categories})
}

func (a *API) createMLModel(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in VisualAiModel
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreateMLModel(r.Context(), p.Scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) analyzeVisualModel(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	report, err := a.svc.RunModelAnalysis(r.Context(), p.Scope, chi.URLParam(r, "id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, report)
}

func (a *API) answerNLQ(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in struct {
		Question string `json:"question"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.AnswerNLQ(r.Context(), p.Scope, in.Question)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) analyzeChecklistVision(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	report, err := a.svc.AnalyzeChecklistVision(r.Context(), p.Scope, chi.URLParam(r, "checklistId"), r.URL.Query().Get("modelId"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, report)
}

func (a *API) listVisionDetections(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	items, err := a.svc.ListVisionDetections(r.Context(), p.Scope, chi.URLParam(r, "checklistId"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"detections": items})
}

func (a *API) reviewVisionDetection(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in struct {
		Decision string `json:"decision"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.ReviewVisionDetection(r.Context(), p.Scope, chi.URLParam(r, "id"), in.Decision)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

var externalScopes = map[string]bool{
	"checklist_open": true, "os_external": true, "quote_supplier": true,
	"budget_approval_2fa": true, "timeline_preview": true,
}

func (a *API) getExternalPortal(w http.ResponseWriter, r *http.Request) {
	payload, err := a.svc.ResolveExternalPortal(r.Context(), chi.URLParam(r, "scope"), chi.URLParam(r, "token"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, payload)
}

func (a *API) submitExternalPortal(w http.ResponseWriter, r *http.Request) {
	var payload map[string]any
	if !decodeJSON(w, r, &payload) {
		return
	}
	if payload == nil {
		payload = map[string]any{}
	}
	scope, token := chi.URLParam(r, "scope"), chi.URLParam(r, "token")
	// Aprovação de orçamento: código errado em massa é travado por link (5 em 15 min).
	guarded := scope == "budget_approval_2fa" && a.portal.Attempts != nil
	if guarded && a.codeBlocked(w, r, token) {
		return
	}
	result, err := a.svc.SubmitExternalPortal(r.Context(), scope, token, payload)
	if guarded {
		if isWrongCode(err) {
			_ = a.portal.Attempts.RegisterFail(r.Context(), portalCodeKey(token))
		} else if err == nil {
			_ = a.portal.Attempts.Reset(r.Context(), portalCodeKey(token))
		}
	}
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (a *API) listDistributors(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	items, err := a.svc.ListDistributors(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (a *API) createDistributor(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in Distributor
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreateDistributor(r.Context(), p.Scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) aggregateBi(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in BiAggregateRequest
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.AggregateBi(r.Context(), p.Scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}
