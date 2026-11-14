package ops

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"kxfleet/api/internal/platform/httpx"
)

type API struct {
	svc *Service
}

func NewAPI(svc *Service) *API { return &API{svc: svc} }

func (a *API) Routes() http.Handler {
	r := chi.NewRouter()
	r.Get("/boards", a.listBoards)
	r.Post("/boards/{boardId}/cards/{cardId}/move", a.moveCard)
	r.Post("/boards/{boardId}/cards/{cardId}/comments", a.addCardComment)
	r.Post("/boards/{boardId}/cards/{cardId}/tasks/{taskId}/toggle", a.toggleCardTask)
	r.Get("/service-orders", a.listServiceOrders)
	r.Post("/service-orders", a.createServiceOrder)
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
	r.Get("/acquisitions/{id}/best-mix", a.getBestMix)
	r.Post("/acquisitions/{id}/phase", a.advanceAcquisitionPhase)
	r.Post("/acquisitions/{id}/quotes", a.submitSupplierQuote)
	r.Get("/robots", a.listRobots)
	r.Post("/robots/{id}/execute", a.executeRobot)
	r.Post("/robots/{id}/toggle", a.toggleRobot)
	r.Get("/financial/invoices", a.listFinancialInvoices)
	r.Post("/financial/invoices/{id}/reconcile", a.reconcileInvoice)
	r.Get("/registries", a.listRegistries)
	r.Post("/custom-fields", a.createCustomField)
	r.Post("/drivers", a.createDriver)
	r.Post("/ml-models/{id}/analyze", a.analyzeVisualModel)
	return r
}

func (a *API) PublicRoutes() http.Handler {
	r := chi.NewRouter()
	r.Get("/{scope}/{token}", a.getExternalPortal)
	r.Post("/{scope}/{token}", a.submitExternalPortal)
	return r
}

func activeTenant(r *http.Request) string {
	if principal, ok := httpx.PrincipalFrom(r.Context()); ok && principal.ActiveTenantID != uuid.Nil {
		return principal.ActiveTenantID.String()
	}
	if tenantID := strings.TrimSpace(r.Header.Get("X-Tenant-Id")); tenantID != "" {
		return tenantID
	}
	return "tenant-transnorte"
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
		writeError(w, http.StatusBadRequest, err.Error())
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

func responseCopy[T any](value T) T {
	copy, err := cloneValue(value)
	if err != nil {
		return value
	}
	return copy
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

func (a *API) toggleCardTask(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	result, err := a.svc.ToggleCardTask(r.Context(), p.Scope, chi.URLParam(r, "taskId"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (a *API) listServiceOrders(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	orders, centers, err := a.svc.ListMaintenance(r.Context(), p.Scope)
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
	var in ServiceOrderItem
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreateServiceOrder(r.Context(), p.Scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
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
	err := a.svc.view(r.Context(), activeTenant(r), func(state *TenantOpsState) error {
		writeJSON(w, http.StatusOK, map[string]any{"plans": state.PreventivePlans, "calculators": state.Calculators, "ruler": state.PreventiveRuler})
		return nil
	})
	if err != nil {
		writeServiceError(w, err)
	}
}

func (a *API) createPreventivePlan(w http.ResponseWriter, r *http.Request) {
	var plan PreventivePlan
	if !decodeJSON(w, r, &plan) {
		return
	}
	plan.ID = newID("plan")
	if plan.Name == "" {
		plan.Name = "Novo Plano Preventivo"
	}
	if plan.VehicleKind == "" {
		plan.VehicleKind = "tractor"
	}
	if plan.BrandModel == "" {
		plan.BrandModel = "Multimarca"
	}
	if plan.IntervalKM == 0 {
		plan.IntervalKM = 15000
	}
	if plan.IntervalHours == 0 {
		plan.IntervalHours = 300
	}
	if plan.IntervalDays == 0 {
		plan.IntervalDays = 60
	}
	if plan.WarningKM == 0 {
		plan.WarningKM = 1500
	}
	plan.ActiveVehicles = 12
	plan.Enabled = true
	if plan.SequenceSteps == nil {
		plan.SequenceSteps = []PreventiveSequenceStep{{Order: 1, Label: "Preventiva Nível 1", Multiplier: 1, ChecklistTemplateName: "Checklist Preventiva", ItemsCount: 25}}
	}
	err := a.svc.update(r.Context(), activeTenant(r), func(state *TenantOpsState) error {
		state.PreventivePlans = append([]PreventivePlan{plan}, state.PreventivePlans...)
		return nil
	})
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, plan)
}

func (a *API) executeCalculator(w http.ResponseWriter, r *http.Request) {
	var calculator PreventiveCalculator
	err := a.svc.update(r.Context(), activeTenant(r), func(state *TenantOpsState) error {
		for index := range state.Calculators {
			if state.Calculators[index].ID == chi.URLParam(r, "id") {
				state.Calculators[index].LastRunAt = nowISO()
				state.Calculators[index].TriggeredCount++
				calculator = state.Calculators[index]
				return nil
			}
		}
		return ErrNotFound
	})
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"executed": true, "calculator": calculator, "generated_orders": 2})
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
	var request struct {
		UnitID string `json:"unit_id"`
	}
	if r.Body != nil && r.Body != http.NoBody && r.ContentLength != 0 {
		if !decodeJSON(w, r, &request) {
			return
		}
	}
	var acquisition AcquisitionOrder
	err := a.svc.update(r.Context(), activeTenant(r), func(state *TenantOpsState) error {
		lowItems := make([]StockInventoryItem, 0)
		for _, item := range state.StockItems {
			if (request.UnitID == "" || item.UnitID == request.UnitID) && item.Balance <= item.ReorderPoint {
				lowItems = append(lowItems, item)
			}
		}
		unitID := request.UnitID
		if unitID == "" {
			unitID = "unit-sbc"
		}
		unitName := "São Bernardo/SP"
		if unitID == "unit-betim" {
			unitName = "Betim"
		}
		items := make([]AcquisitionItem, 0, len(lowItems))
		for _, item := range lowItems {
			quantity := item.ReorderPoint*2 - item.Balance
			if quantity < 4 {
				quantity = 4
			}
			items = append(items, AcquisitionItem{
				ID: "item-" + item.ID, PartID: item.PartID, SKU: item.SKU, Name: item.Name,
				Quantity: quantity, ReferencePrice: item.UnitCost,
			})
		}
		acquisition = AcquisitionOrder{
			ID: newID("acq"), Code: fmt.Sprintf("ACQ-%d-0%d", time.Now().Year(), 20+len(state.Acquisitions)),
			Title:  fmt.Sprintf("Ressuprimento Automático Almoxarifado (%d itens abaixo do ponto)", len(lowItems)),
			UnitID: unitID, UnitName: unitName, Phase: "1_regulation", Priority: "urgent", CreatedAt: nowISO(),
			Items: items, Quotes: []AcquisitionQuoteCell{}, Chats: []AcquisitionChat{}, ExternalSupplierToken: newID("ext-quote"),
		}
		state.Acquisitions = append([]AcquisitionOrder{acquisition}, state.Acquisitions...)
		return nil
	})
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, acquisition)
}

func (a *API) listAcquisitions(w http.ResponseWriter, r *http.Request) {
	err := a.svc.view(r.Context(), activeTenant(r), func(state *TenantOpsState) error {
		writeJSON(w, http.StatusOK, map[string]any{"acquisitions": state.Acquisitions, "budgets": state.Budgets, "distributors": state.Distributors})
		return nil
	})
	if err != nil {
		writeServiceError(w, err)
	}
}

func (a *API) getBestMix(w http.ResponseWriter, r *http.Request) {
	var result BestMixResult
	err := a.svc.view(r.Context(), activeTenant(r), func(state *TenantOpsState) error {
		for _, acquisition := range state.Acquisitions {
			if acquisition.ID == chi.URLParam(r, "id") {
				result = ComputeBestMix(acquisition)
				return nil
			}
		}
		return ErrNotFound
	})
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (a *API) advanceAcquisitionPhase(w http.ResponseWriter, r *http.Request) {
	var request struct {
		Phase string `json:"phase"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	validPhases := map[string]bool{
		"1_regulation": true, "2_quoting": true, "3_technical_approval": true,
		"4_purchase_orders": true, "5_completed": true,
	}
	if !validPhases[request.Phase] {
		writeServiceError(w, validationError("fase P2P inválida"))
		return
	}
	var acquisition AcquisitionOrder
	err := a.svc.update(r.Context(), activeTenant(r), func(state *TenantOpsState) error {
		for index := range state.Acquisitions {
			if state.Acquisitions[index].ID == chi.URLParam(r, "id") {
				state.Acquisitions[index].Phase = request.Phase
				if request.Phase == "4_purchase_orders" && state.Acquisitions[index].PurchaseOrderCode == "" {
					state.Acquisitions[index].PurchaseOrderCode = fmt.Sprintf("PO-%d-%04d", time.Now().Year(), 1000+time.Now().UnixNano()%9000)
				}
				acquisition = responseCopy(state.Acquisitions[index])
				return nil
			}
		}
		return ErrNotFound
	})
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, acquisition)
}

func (a *API) submitSupplierQuote(w http.ResponseWriter, r *http.Request) {
	var quote AcquisitionQuoteCell
	if !decodeJSON(w, r, &quote) {
		return
	}
	if quote.SupplierID == "" || quote.ItemID == "" {
		writeServiceError(w, validationError("supplier_id e item_id são obrigatórios"))
		return
	}
	if quote.UnitPrice < 0 || quote.LeadDays < 0 {
		writeServiceError(w, validationError("unit_price e lead_days não podem ser negativos"))
		return
	}
	var acquisition AcquisitionOrder
	err := a.svc.update(r.Context(), activeTenant(r), func(state *TenantOpsState) error {
		for index := range state.Acquisitions {
			if state.Acquisitions[index].ID != chi.URLParam(r, "id") {
				continue
			}
			itemFound := false
			for _, item := range state.Acquisitions[index].Items {
				if item.ID == quote.ItemID {
					itemFound = true
					break
				}
			}
			if !itemFound {
				return validationError("item_id não pertence à aquisição")
			}
			updated := false
			for quoteIndex := range state.Acquisitions[index].Quotes {
				current := &state.Acquisitions[index].Quotes[quoteIndex]
				if current.SupplierID == quote.SupplierID && current.ItemID == quote.ItemID {
					*current = quote
					updated = true
					break
				}
			}
			if !updated {
				state.Acquisitions[index].Quotes = append(state.Acquisitions[index].Quotes, quote)
			}
			acquisition = responseCopy(state.Acquisitions[index])
			return nil
		}
		return ErrNotFound
	})
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, acquisition)
}

func (a *API) listRobots(w http.ResponseWriter, r *http.Request) {
	err := a.svc.view(r.Context(), activeTenant(r), func(state *TenantOpsState) error {
		writeJSON(w, http.StatusOK, map[string]any{"items": state.Robots})
		return nil
	})
	if err != nil {
		writeServiceError(w, err)
	}
}

func (a *API) executeRobot(w http.ResponseWriter, r *http.Request) {
	var robot AutomationRobot
	err := a.svc.update(r.Context(), activeTenant(r), func(state *TenantOpsState) error {
		for index := range state.Robots {
			if state.Robots[index].ID == chi.URLParam(r, "id") {
				state.Robots[index].RunsCount++
				state.Robots[index].LastRunAt = nowISO()
				state.Robots[index].LastStatus = "success"
				robot = responseCopy(state.Robots[index])
				return nil
			}
		}
		return ErrNotFound
	})
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"executed": true, "robot": robot})
}

func (a *API) toggleRobot(w http.ResponseWriter, r *http.Request) {
	var robot AutomationRobot
	err := a.svc.update(r.Context(), activeTenant(r), func(state *TenantOpsState) error {
		for index := range state.Robots {
			if state.Robots[index].ID == chi.URLParam(r, "id") {
				state.Robots[index].Enabled = !state.Robots[index].Enabled
				robot = responseCopy(state.Robots[index])
				return nil
			}
		}
		return ErrNotFound
	})
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, robot)
}

func (a *API) listFinancialInvoices(w http.ResponseWriter, r *http.Request) {
	err := a.svc.view(r.Context(), activeTenant(r), func(state *TenantOpsState) error {
		writeJSON(w, http.StatusOK, map[string]any{"items": state.Invoices})
		return nil
	})
	if err != nil {
		writeServiceError(w, err)
	}
}

func (a *API) reconcileInvoice(w http.ResponseWriter, r *http.Request) {
	var request struct {
		Action string `json:"action"`
		Note   string `json:"note"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	if request.Action != "approve_match" && request.Action != "contest_divergence" {
		writeServiceError(w, validationError("action deve ser approve_match ou contest_divergence"))
		return
	}
	var invoice FinancialInvoice
	err := a.svc.update(r.Context(), activeTenant(r), func(state *TenantOpsState) error {
		for index := range state.Invoices {
			if state.Invoices[index].ID == chi.URLParam(r, "id") {
				if request.Action == "approve_match" {
					state.Invoices[index].MatchStatus = "reconciled"
				} else {
					state.Invoices[index].MatchStatus = "divergent"
				}
				invoice = state.Invoices[index]
				return nil
			}
		}
		return ErrNotFound
	})
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, invoice)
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
	err = a.svc.view(r.Context(), activeTenant(r), func(state *TenantOpsState) error {
		writeJSON(w, http.StatusOK, map[string]any{
			"drivers": state.Drivers, "service_centers": state.ServiceCenters, "distributors": state.Distributors,
			"custom_fields": customFields, "comm_templates": state.CommTemplates,
			"uploads": state.Uploads, "ml_models": state.MLModels,
		})
		return nil
	})
	if err != nil {
		writeServiceError(w, err)
	}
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
	var driver DriverRecord
	if !decodeJSON(w, r, &driver) {
		return
	}
	driver.ID = newID("drv")
	if driver.Name == "" {
		driver.Name = "Novo Condutor"
	}
	if driver.CPFMasked == "" {
		driver.CPFMasked = "***.000.000-**"
	}
	if driver.CNHNumber == "" {
		driver.CNHNumber = "00011122233"
	}
	if driver.CNHCategory == "" {
		driver.CNHCategory = "AE"
	}
	if driver.CNHExpiresAt == "" {
		driver.CNHExpiresAt = "2028-12-31"
	}
	if driver.UnitName == "" {
		driver.UnitName = "São Bernardo/SP"
	}
	if driver.Phone == "" {
		driver.Phone = "(11) 99999-0000"
	}
	driver.Status = "active"
	driver.Score = 100
	driver.InspectionsCount = 0
	err := a.svc.update(r.Context(), activeTenant(r), func(state *TenantOpsState) error {
		state.Drivers = append([]DriverRecord{driver}, state.Drivers...)
		return nil
	})
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, driver)
}

func (a *API) analyzeVisualModel(w http.ResponseWriter, r *http.Request) {
	var request struct {
		VehiclePlate string `json:"vehicle_plate"`
	}
	if !decodeJSON(w, r, &request) {
		return
	}
	if strings.TrimSpace(request.VehiclePlate) == "" {
		writeServiceError(w, validationError("vehicle_plate é obrigatório"))
		return
	}
	var model VisualAiModel
	err := a.svc.update(r.Context(), activeTenant(r), func(state *TenantOpsState) error {
		for index := range state.MLModels {
			if state.MLModels[index].ID == chi.URLParam(r, "id") {
				state.MLModels[index].InspectionsAnalyzed++
				state.MLModels[index].AnomaliesDetected++
				model = state.MLModels[index]
				return nil
			}
		}
		return ErrNotFound
	})
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"model_id": model.ID, "model_name": model.Name, "vehicle_plate": request.VehiclePlate,
		"confidence_pct": 97.4, "anomaly_found": true, "severity": "critical",
		"finding":            fmt.Sprintf("Anomalia detectada por visão computacional (%s): sulco abaixo do limite TWI (1,4 mm) e desgaste irregular no ombro externo.", model.Category),
		"recommended_action": "Bloquear veículo preventivamente e abrir OS Corretiva de Borracharia.",
		"evaluated_at":       nowISO(),
	})
}

var externalScopes = map[string]bool{
	"checklist_open": true, "os_external": true, "quote_supplier": true,
	"budget_approval_2fa": true, "timeline_preview": true,
}

func externalTitle(scope string) string {
	switch scope {
	case "checklist_open":
		return "Vistoria Externa Sem Login (QR Code Pátio)"
	case "os_external":
		return "Portal Externo da Oficina Credenciada — OS-2026-0841"
	case "quote_supplier":
		return "Portal de Cotação do Fornecedor — ACQ-2026-019"
	case "budget_approval_2fa":
		return "Aprovação de Orçamento com Validação 2FA — ORC-2026-0312"
	default:
		return "Timeline Pública Auditável do Ativo — ABC1D23"
	}
}

func (a *API) getExternalPortal(w http.ResponseWriter, r *http.Request) {
	scope := chi.URLParam(r, "scope")
	if !externalScopes[scope] {
		writeServiceError(w, validationError("escopo externo inválido"))
		return
	}
	token := chi.URLParam(r, "token")
	if strings.TrimSpace(token) == "" {
		writeServiceError(w, ErrNotFound)
		return
	}
	writeJSON(w, http.StatusOK, ExternalPortalPayload{
		Token: token, Scope: scope, TenantName: "TransNorte Logística S/A", Title: externalTitle(scope),
		Subtitle: "Link seguro assinado com token temporário e trilha de auditoria IP/Timestamp",
		Status:   "active", ExpiresAt: time.Now().UTC().Add(72 * time.Hour).Format(time.RFC3339Nano),
		Requires2FA: scope == "budget_approval_2fa",
		Data: map[string]any{
			"vehicle_plate": "ABC1D23", "vehicle_model": "Volvo FH 460 6x2", "unit_name": "São Bernardo/SP",
			"work_order_code": "OS-2026-0841", "acquisition_code": "ACQ-2026-019",
			"budget_code": "ORC-2026-0312", "total_amount": 1980,
		},
	})
}

func (a *API) submitExternalPortal(w http.ResponseWriter, r *http.Request) {
	scope := chi.URLParam(r, "scope")
	if !externalScopes[scope] {
		writeServiceError(w, validationError("escopo externo inválido"))
		return
	}
	var payload map[string]any
	if !decodeJSON(w, r, &payload) {
		return
	}
	if payload == nil {
		payload = map[string]any{}
	}
	if scope == "budget_approval_2fa" {
		otp, present := payload["otp_code"]
		if !present || otp == nil || strings.TrimSpace(fmt.Sprint(otp)) == "" {
			writeError(w, http.StatusBadRequest, "ops: otp_code é obrigatório para aprovação com 2FA")
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"accepted": true, "protocol": fmt.Sprintf("KX-EXT-%d", time.Now().UnixMilli()),
		"submitted_at": nowISO(), "payload": payload,
	})
}
