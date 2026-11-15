package ops

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/require"
)

func newTestHandler() (http.Handler, *Service) {
	svc := NewService(nil, nil, "", nil)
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
	original := acquisition
	original.Items = append([]AcquisitionItem(nil), acquisition.Items...)
	original.Quotes = append([]AcquisitionQuoteCell(nil), acquisition.Quotes...)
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

// Todos os módulos operacionais passaram a exigir principal autenticado e a ler
// do backend relacional por tenant (RLS), então o smoke test de rotas anônimas
// perdeu objeto: a cobertura de cada módulo vive nos respectivos
// *_acceptance_test.go (testcontainers + RLS).

// Kanban/Gestão Diária migrou para o backend relacional (migration 0016); a
// cobertura end-to-end vive em kanban_acceptance_test.go (testcontainers + RLS).

// OS e Peças migraram para o backend relacional (migration 0015); a cobertura
// end-to-end vive em maintenance_acceptance_test.go (testcontainers + RLS).

// Almoxarifado migrou para o backend relacional (migration 0018); a cobertura
// end-to-end vive em stock_acceptance_test.go (testcontainers + RLS).

// Manutenção Preventiva migrou para o backend relacional (migration 0020); a
// cobertura end-to-end vive em preventive_acceptance_test.go (testcontainers + RLS).

// Aquisições (P2P), ressuprimento e orçamentos migraram para o backend relacional
// (migration 0024): a cesta é cadastrada pelo cliente ou derivada do estoque real
// abaixo do ponto de reposição, as cotações são enviadas pelos fornecedores e o
// Best-Mix é calculado sobre elas. A cobertura end-to-end vive em
// aquisicoes_acceptance_test.go (testcontainers + RLS). O cálculo puro do
// Best-Mix continua coberto por TestComputeBestMix acima.

// Orquestrador migrou para o backend relacional (migration 0025): os robôs são
// cadastrados pelo cliente e executar um robô age sobre dados reais (NCs críticas
// sem OS, estoque abaixo do ponto, OS fora do SLA). A cobertura end-to-end vive
// em orquestrador_acceptance_test.go (testcontainers + RLS).

// IA de inspeção migrou para o backend relacional (migration 0023): o cliente
// registra os modelos e a análise deriva das não conformidades reais da
// categoria vinculada. A cobertura end-to-end vive em ia_acceptance_test.go
// (testcontainers + RLS): derivação de métricas, análise e isolamento por tenant.

// Financeiro migrou para o backend relacional (migration 0022): a NF-e é lançada
// pelo cliente e conciliada contra a OS real (service_orders.actual_cost). A
// cobertura end-to-end vive em financeiro_acceptance_test.go (testcontainers +
// RLS): match, divergência, pending sem OS, reconciliação e isolamento por tenant.

// Condutores, templates de comunicação e jobs de importação migraram para o
// backend relacional (migration 0026) e nascem vazios: a cobertura vive em
// cadastros_acceptance_test.go (testcontainers + RLS).

// Os portais públicos passaram a resolver o registro real pelo token (capability):
// OS pelo external_token, cotação pelo external_supplier_token, orçamento pelo
// external_token e vistoria/timeline pelo qr_code do veículo. A cobertura vive em
// portal_acceptance_test.go (testcontainers), incluindo token desconhecido.

func TestValidationAndNotFound(t *testing.T) {
	handler, _ := newTestHandler()
	response := requestJSON(t, handler, http.MethodGet, "/v1/public/ext/invalid/token", nil, "")
	require.Equal(t, http.StatusBadRequest, response.Code)
}
