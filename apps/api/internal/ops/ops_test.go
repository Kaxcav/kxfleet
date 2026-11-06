package ops

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/platform/httpx"
)

func newTestHandler() (http.Handler, *Service) {
	svc := NewService(nil)
	api := NewAPI(svc)
	router := chi.NewRouter()
	router.Mount("/v1/ops", api.Routes())
	router.Mount("/v1/public/ext", api.PublicRoutes())
	return router, svc
}

func requestJSON(t *testing.T, handler http.Handler, method, path string, body any, tenantID string) *httptest.ResponseRecorder {
	t.Helper()
	var input *bytes.Reader
	if body == nil {
		input = bytes.NewReader(nil)
	} else {
		raw, err := json.Marshal(body)
		require.NoError(t, err)
		input = bytes.NewReader(raw)
	}
	req := httptest.NewRequest(method, path, input)
	req.Header.Set("Content-Type", "application/json")
	if tenantID != "" {
		req.Header.Set("X-Tenant-Id", tenantID)
	}
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, req)
	return response
}

func decodeBody[T any](t *testing.T, response *httptest.ResponseRecorder) T {
	t.Helper()
	var output T
	require.NoError(t, json.Unmarshal(response.Body.Bytes(), &output), response.Body.String())
	return output
}

func TestComputeBestMix(t *testing.T) {
	acquisition := AcquisitionOrder{
		ID: "acq-test",
		Items: []AcquisitionItem{
			{ID: "a", Name: "Item A", Quantity: 2, ReferencePrice: 100},
			{ID: "b", Name: "Item B", Quantity: 1, ReferencePrice: 50},
		},
		Quotes: []AcquisitionQuoteCell{
			{SupplierID: "s1", SupplierName: "Fornecedor Um", ItemID: "a", UnitPrice: 80, LeadDays: 5},
			{SupplierID: "s1", SupplierName: "Fornecedor Um", ItemID: "b", UnitPrice: 40, LeadDays: 2},
			{SupplierID: "s2", SupplierName: "Fornecedor Dois", ItemID: "a", UnitPrice: 90, LeadDays: 1},
			{SupplierID: "s2", SupplierName: "Fornecedor Dois", ItemID: "b", UnitPrice: 45, LeadDays: 4},
			{SupplierID: "s3", SupplierName: "Fornecedor Três", ItemID: "a", UnitPrice: 70, LeadDays: 3},
		},
	}
	original := responseCopy(acquisition)
	result := ComputeBestMix(acquisition)
	require.Equal(t, original, acquisition, "o cálculo deve ser puro")
	require.Equal(t, "acq-test", result.AcquisitionID)
	require.Equal(t, 250.0, result.ReferenceTotal)
	require.Equal(t, 180.0, result.LowestPriceMix.Total)
	require.Equal(t, 70.0, result.LowestPriceMix.Savings)
	require.InDelta(t, 28.0, result.LowestPriceMix.SavingsPct, 0.000001)
	require.Equal(t, 3, result.LowestPriceMix.MaxLeadDays)
	require.Len(t, result.LowestPriceMix.Allocations, 2)
	require.Equal(t, "s3", result.LowestPriceMix.Allocations[0].SupplierID)
	require.Equal(t, "s1", result.LowestPriceMix.Allocations[1].SupplierID)
	require.Equal(t, 220.0, result.FastestDeliveryMix.Total)
	require.Equal(t, 30.0, result.FastestDeliveryMix.Savings)
	require.Equal(t, 2, result.FastestDeliveryMix.MaxLeadDays)
	require.Equal(t, "s2", result.FastestDeliveryMix.Allocations[0].SupplierID)
	require.Equal(t, "s1", result.FastestDeliveryMix.Allocations[1].SupplierID)
	require.Equal(t, BestMixSingleSupplier{SupplierID: "s1", SupplierName: "Fornecedor Um", Total: 200, MaxLeadDays: 5}, result.SingleSupplierBest)
}

func TestRoutesListOperationalModules(t *testing.T) {
	handler, _ := newTestHandler()
	tests := []struct {
		path string
		keys []string
	}{
		{"/v1/ops/boards", []string{"items", "offenders"}},
		{"/v1/ops/service-orders", []string{"items", "service_centers"}},
		{"/v1/ops/preventive", []string{"plans", "calculators", "ruler"}},
		{"/v1/ops/parts", []string{"catalog", "requests"}},
		{"/v1/ops/stock", []string{"items", "movements"}},
		{"/v1/ops/acquisitions", []string{"acquisitions", "budgets", "distributors"}},
		{"/v1/ops/robots", []string{"items"}},
		{"/v1/ops/financial/invoices", []string{"items"}},
		{"/v1/ops/registries", []string{"drivers", "service_centers", "distributors", "custom_fields", "comm_templates", "uploads", "ml_models"}},
	}
	for _, test := range tests {
		t.Run(test.path, func(t *testing.T) {
			response := requestJSON(t, handler, http.MethodGet, test.path, nil, "tenant-routes")
			require.Equal(t, http.StatusOK, response.Code, response.Body.String())
			require.Contains(t, response.Header().Get("Content-Type"), "application/json")
			body := decodeBody[map[string]json.RawMessage](t, response)
			for _, key := range test.keys {
				require.Contains(t, body, key)
				require.NotEqual(t, "null", string(body[key]), key)
			}
		})
	}
}

func TestKanbanCardWorkflow(t *testing.T) {
	handler, _ := newTestHandler()
	tenant := "tenant-kanban"

	response := requestJSON(t, handler, http.MethodPost, "/v1/ops/boards/board-manutencao/cards/card-01/move", map[string]string{"column_id": "col-qualidade"}, tenant)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	moved := decodeBody[KanbanCard](t, response)
	require.Equal(t, "col-qualidade", moved.ColumnID)
	require.NotEmpty(t, moved.EnteredStageAt)

	response = requestJSON(t, handler, http.MethodPost, "/v1/ops/boards/board-manutencao/cards/card-01/comments", map[string]string{"body": "@maria.silva validar com @joao-01 antes da liberação"}, tenant)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	comment := decodeBody[KanbanComment](t, response)
	require.Equal(t, []string{"maria.silva", "joao-01"}, comment.Mentions)
	require.Equal(t, "Operador Autenticado", comment.AuthorName)

	response = requestJSON(t, handler, http.MethodPost, "/v1/ops/boards/board-manutencao/cards/card-01/tasks/t-2/toggle", nil, tenant)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	require.Equal(t, map[string]bool{"ok": true}, decodeBody[map[string]bool](t, response))

	response = requestJSON(t, handler, http.MethodGet, "/v1/ops/boards", nil, tenant)
	boards := decodeBody[struct {
		Items []KanbanBoard `json:"items"`
	}](t, response)
	card := boards.Items[0].Cards[0]
	require.Equal(t, "col-qualidade", card.ColumnID)
	require.True(t, card.Tasks[1].Done)
	require.Len(t, card.Comments, 2)

	response = requestJSON(t, handler, http.MethodGet, "/v1/ops/boards", nil, "tenant-other")
	other := decodeBody[struct {
		Items []KanbanBoard `json:"items"`
	}](t, response)
	require.Equal(t, "col-triagem", other.Items[0].Cards[0].ColumnID, "outro tenant deve receber seed independente")
}

func TestServiceOrderParentChildAndStep(t *testing.T) {
	handler, _ := newTestHandler()
	tenant := "tenant-orders"
	response := requestJSON(t, handler, http.MethodPost, "/v1/ops/service-orders", map[string]any{
		"parent_id": "os-e2e", "title": "OS Filha: teste de estanqueidade", "category": "Freios",
	}, tenant)
	require.Equal(t, http.StatusCreated, response.Code, response.Body.String())
	created := decodeBody[ServiceOrderItem](t, response)
	require.Equal(t, "os-e2e", created.ParentID)
	require.Equal(t, "open", created.Step)
	require.NotEmpty(t, created.ID)
	require.NotEmpty(t, created.ExternalToken)

	response = requestJSON(t, handler, http.MethodPost, "/v1/ops/service-orders/"+created.ID+"/step", map[string]string{"step": "completed"}, tenant)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	completed := decodeBody[ServiceOrderItem](t, response)
	require.Equal(t, "completed", completed.Step)
	require.NotEmpty(t, completed.CompletedAt)

	response = requestJSON(t, handler, http.MethodGet, "/v1/ops/service-orders", nil, tenant)
	orders := decodeBody[struct {
		Items []ServiceOrderItem `json:"items"`
	}](t, response)
	for _, order := range orders.Items {
		if order.ID == "os-e2e" {
			require.Equal(t, 2, order.ChildrenCount)
			return
		}
	}
	t.Fatal("OS pai não encontrada")
}

func TestPreventivePlanAndCalculatorExecution(t *testing.T) {
	handler, _ := newTestHandler()
	tenant := "tenant-preventive"
	response := requestJSON(t, handler, http.MethodPost, "/v1/ops/preventive/plans", map[string]any{"name": "Plano Leves 10k"}, tenant)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	plan := decodeBody[PreventivePlan](t, response)
	require.Equal(t, "Plano Leves 10k", plan.Name)
	require.True(t, plan.Enabled)
	require.NotEmpty(t, plan.SequenceSteps)

	response = requestJSON(t, handler, http.MethodPost, "/v1/ops/preventive/calculators/calc-01/execute", nil, tenant)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	execution := decodeBody[struct {
		Executed        bool                 `json:"executed"`
		Calculator      PreventiveCalculator `json:"calculator"`
		GeneratedOrders int                  `json:"generated_orders"`
	}](t, response)
	require.True(t, execution.Executed)
	require.Equal(t, 6, execution.Calculator.TriggeredCount)
	require.NotEmpty(t, execution.Calculator.LastRunAt)
	require.Equal(t, 2, execution.GeneratedOrders)
}

func TestStockReplenishmentQuotesAndBestMix(t *testing.T) {
	handler, _ := newTestHandler()
	tenant := "tenant-supply"
	response := requestJSON(t, handler, http.MethodPost, "/v1/ops/parts/requests", map[string]any{
		"part_id": "freio", "vehicle_id": "vehicle-e2e", "vehicle_plate": "ABC1D23", "quantity": 2,
	}, tenant)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	partRequest := decodeBody[PartRequestItem](t, response)
	require.Equal(t, "REQ-0004", partRequest.Code)
	require.Equal(t, 2560.0, partRequest.TotalCost)
	require.Equal(t, "pending", partRequest.Status)

	response = requestJSON(t, handler, http.MethodPost, "/v1/ops/stock/print-labels", map[string]any{"item_ids": []string{"stk-02", "stk-03"}, "format": "thermal_zebra"}, tenant)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	printed := decodeBody[map[string]any](t, response)
	require.Equal(t, 2.0, printed["printed"])
	require.Equal(t, "thermal_zebra", printed["format"])

	response = requestJSON(t, handler, http.MethodPost, "/v1/ops/stock/replenishment", nil, tenant)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	replenishment := decodeBody[AcquisitionOrder](t, response)
	require.Equal(t, "1_regulation", replenishment.Phase)
	require.Len(t, replenishment.Items, 4)
	require.Equal(t, "urgent", replenishment.Priority)

	response = requestJSON(t, handler, http.MethodGet, "/v1/ops/acquisitions/acq-01/best-mix", nil, tenant)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	mix := decodeBody[BestMixResult](t, response)
	require.Equal(t, 12170.0, mix.ReferenceTotal)
	require.Equal(t, 10785.0, mix.LowestPriceMix.Total)
	require.Equal(t, 1385.0, mix.LowestPriceMix.Savings)
	require.Equal(t, 11125.0, mix.FastestDeliveryMix.Total)
	require.Equal(t, "rodobens", mix.SingleSupplierBest.SupplierID)

	response = requestJSON(t, handler, http.MethodPost, "/v1/ops/acquisitions/acq-01/quotes", AcquisitionQuoteCell{
		SupplierID: "diesel-norte", SupplierName: "Diesel Norte", ItemID: "item-freio", UnitPrice: 1100, LeadDays: 1, BrandOffered: "Knorr", InStock: true,
	}, tenant)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	updated := decodeBody[AcquisitionOrder](t, response)
	require.Len(t, updated.Quotes, 9)

	response = requestJSON(t, handler, http.MethodPost, "/v1/ops/acquisitions/acq-01/phase", map[string]string{"phase": "4_purchase_orders"}, tenant)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	purchased := decodeBody[AcquisitionOrder](t, response)
	require.Equal(t, "4_purchase_orders", purchased.Phase)
	require.True(t, strings.HasPrefix(purchased.PurchaseOrderCode, "PO-"))
}

func TestRobotAndRegistryMutations(t *testing.T) {
	handler, _ := newTestHandler()
	tenant := "tenant-automation"
	response := requestJSON(t, handler, http.MethodPost, "/v1/ops/robots/rob-01/execute", nil, tenant)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	execution := decodeBody[struct {
		Executed bool            `json:"executed"`
		Robot    AutomationRobot `json:"robot"`
	}](t, response)
	require.True(t, execution.Executed)
	require.Equal(t, 143, execution.Robot.RunsCount)
	require.Equal(t, "success", execution.Robot.LastStatus)

	response = requestJSON(t, handler, http.MethodPost, "/v1/ops/robots/rob-01/toggle", nil, tenant)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	require.False(t, decodeBody[AutomationRobot](t, response).Enabled)

	response = requestJSON(t, handler, http.MethodPost, "/v1/ops/custom-fields", map[string]any{"code": "pressao_freio", "label": "Pressão do Freio", "field_type": "DECIMAL"}, tenant)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	require.Equal(t, "pressao_freio", decodeBody[CustomFieldDef](t, response).Code)

	response = requestJSON(t, handler, http.MethodPost, "/v1/ops/drivers", map[string]any{"name": "Motorista Teste"}, tenant)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	require.Equal(t, "active", decodeBody[DriverRecord](t, response).Status)

	response = requestJSON(t, handler, http.MethodPost, "/v1/ops/ml-models/ml-01/analyze", map[string]string{"vehicle_plate": "ABC1D23"}, tenant)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	diagnosis := decodeBody[map[string]any](t, response)
	require.Equal(t, true, diagnosis["anomaly_found"])
	require.Equal(t, "critical", diagnosis["severity"])
	require.Equal(t, 97.4, diagnosis["confidence_pct"])
}

func TestFinancialThreeWayMatch(t *testing.T) {
	handler, _ := newTestHandler()
	tenant := "tenant-financial"
	response := requestJSON(t, handler, http.MethodPost, "/v1/ops/financial/invoices/inv-01/reconcile", map[string]string{"action": "approve_match", "note": "OS × orçamento × NF iguais"}, tenant)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	matched := decodeBody[FinancialInvoice](t, response)
	require.Equal(t, "reconciled", matched.MatchStatus)
	require.Equal(t, matched.OSAmount, matched.BudgetAmount)
	require.Equal(t, matched.BudgetAmount, matched.NFAmount)
	require.Zero(t, matched.DivergenceAmount)

	response = requestJSON(t, handler, http.MethodPost, "/v1/ops/financial/invoices/inv-02/reconcile", map[string]string{"action": "contest_divergence", "note": "NF excede orçamento"}, tenant)
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	divergent := decodeBody[FinancialInvoice](t, response)
	require.Equal(t, "divergent", divergent.MatchStatus)
	require.Equal(t, 210.0, divergent.DivergenceAmount)
	require.Equal(t, divergent.NFAmount-divergent.BudgetAmount, divergent.DivergenceAmount)
}

func TestExternalPortalRequires2FA(t *testing.T) {
	handler, _ := newTestHandler()
	response := requestJSON(t, handler, http.MethodGet, "/v1/public/ext/budget_approval_2fa/ext-budget-0312-token", nil, "")
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	portal := decodeBody[ExternalPortalPayload](t, response)
	require.Equal(t, "budget_approval_2fa", portal.Scope)
	require.Equal(t, "ext-budget-0312-token", portal.Token)
	require.True(t, portal.Requires2FA)
	require.Equal(t, "ORC-2026-0312", portal.Data["budget_code"])

	response = requestJSON(t, handler, http.MethodPost, "/v1/public/ext/budget_approval_2fa/ext-budget-0312-token", map[string]any{"decision": "approved", "otp_code": "  "}, "")
	require.Equal(t, http.StatusBadRequest, response.Code, response.Body.String())

	response = requestJSON(t, handler, http.MethodPost, "/v1/public/ext/budget_approval_2fa/ext-budget-0312-token", map[string]any{"decision": "approved", "otp_code": "123456"}, "")
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
	submission := decodeBody[struct {
		Accepted    bool           `json:"accepted"`
		Protocol    string         `json:"protocol"`
		SubmittedAt string         `json:"submitted_at"`
		Payload     map[string]any `json:"payload"`
	}](t, response)
	require.True(t, submission.Accepted)
	require.True(t, strings.HasPrefix(submission.Protocol, "KX-EXT-"))
	require.NotEmpty(t, submission.SubmittedAt)
	require.Equal(t, "123456", submission.Payload["otp_code"])

	response = requestJSON(t, handler, http.MethodPost, "/v1/public/ext/timeline_preview/public-token", map[string]any{"event": "viewed"}, "")
	require.Equal(t, http.StatusOK, response.Code, response.Body.String())
}

func TestActiveTenantPrecedence(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/v1/ops/boards", nil)
	require.Equal(t, "tenant-transnorte", activeTenant(req))
	req.Header.Set("X-Tenant-Id", "tenant-header")
	require.Equal(t, "tenant-header", activeTenant(req))
	tenantID := uuid.New()
	principal := httpx.Principal{ActiveTenantID: tenantID}
	ctx := httpx.WithPrincipal(context.Background(), principal)
	require.Equal(t, tenantID.String(), activeTenant(req.WithContext(ctx)))
}

func TestValidationAndNotFound(t *testing.T) {
	handler, _ := newTestHandler()
	response := requestJSON(t, handler, http.MethodPost, "/v1/ops/service-orders/missing/step", map[string]string{"step": "completed"}, "tenant-errors")
	require.Equal(t, http.StatusNotFound, response.Code)
	response = requestJSON(t, handler, http.MethodPost, "/v1/ops/service-orders/os-e2e/step", map[string]string{"step": "invalid"}, "tenant-errors")
	require.Equal(t, http.StatusBadRequest, response.Code)
	response = requestJSON(t, handler, http.MethodPost, "/v1/ops/boards/board-manutencao/cards/card-01/move", map[string]string{"column_id": "missing"}, "tenant-errors")
	require.Equal(t, http.StatusBadRequest, response.Code)
	response = requestJSON(t, handler, http.MethodGet, "/v1/public/ext/invalid/token", nil, "")
	require.Equal(t, http.StatusBadRequest, response.Code)
}
