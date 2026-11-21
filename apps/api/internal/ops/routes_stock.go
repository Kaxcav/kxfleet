package ops

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// registerStockRoutes registra as rotas de /v1/ops da área: almoxarifado: solicitações, entrega, devolução, transferência.
// Papel mínimo por rota: roleguard.go. Módulo ligado/desligado: access/routes.go.
//
// Tudo novo fica sob /stock/**, que tem regra de módulo (Almoxarifado). /stock-items/{id} não
// tem regra própria em access/routes.go (a regra casa só o caminho exato), por isso editar,
// excluir e as ações em lote ficam em /stock/items/**.
func (a *API) registerStockRoutes(r chi.Router) {
	type opFn = func(*Service, *http.Request, kxdb.Scope, string, []string) (StockRequest, error)
	triage := opFn(func(s *Service, q *http.Request, sc kxdb.Scope, id string, ids []string) (StockRequest, error) {
		return s.TriageStockRequest(q.Context(), sc, id, ids)
	})
	separate := opFn(func(s *Service, q *http.Request, sc kxdb.Scope, id string, ids []string) (StockRequest, error) {
		return s.SeparateStockRequest(q.Context(), sc, id, ids)
	})
	deliver := opFn(func(s *Service, q *http.Request, sc kxdb.Scope, id string, ids []string) (StockRequest, error) {
		return s.DeliverStockRequest(q.Context(), sc, id, ids)
	})
	send := opFn(func(s *Service, q *http.Request, sc kxdb.Scope, id string, ids []string) (StockRequest, error) {
		return s.SendStockTransfer(q.Context(), sc, id, ids)
	})
	receive := opFn(func(s *Service, q *http.Request, sc kxdb.Scope, id string, ids []string) (StockRequest, error) {
		return s.ReceiveStockTransfer(q.Context(), sc, id, ids)
	})

	// Kanban de movimentações
	r.Get("/stock/kanban", a.stockKanban)
	r.Post("/stock/requests", a.stockCreateRequest)
	r.Get("/stock/requests/{id}", a.stockGetRequest)
	r.Post("/stock/requests/{id}/triage", a.stockRequestOp(triage, false))
	r.Post("/stock/requests/{id}/separate", a.stockRequestOp(separate, true))
	r.Post("/stock/requests/{id}/deliver", a.stockRequestOp(deliver, true))
	r.Post("/stock/requests/{id}/send", a.stockRequestOp(send, true))
	r.Post("/stock/requests/{id}/receive", a.stockRequestOp(receive, true))
	r.Post("/stock/requests/{id}/reconcile", a.stockReconcile)
	r.Post("/stock/requests/{id}/cancel", a.stockCancelRequest)
	r.Get("/stock/movements", a.stockMovements)
	r.Get("/stock/movements/{id}/files", a.listStockMovementFiles)
	r.Post("/stock/movements/{id}/files/presign", a.presignStockMovementFiles)
	r.Post("/stock/movements/{id}/files/confirm", a.confirmStockMovementFiles)
	r.Delete("/stock/movements/{id}/files/{fileId}", a.deleteStockMovementFile)
	r.Get("/stock/lookups", a.stockLookups)

	// Inventário
	r.Get("/stock/inventory", a.stockInventory)
	r.Post("/stock/items", a.stockCreateItem)
	r.Patch("/stock/items/{id}", a.stockUpdateItem)
	r.Delete("/stock/items/{id}", a.stockDeleteItem)
	r.Post("/stock/items/bulk-location", a.stockBulkLocation)
	r.Post("/stock/items/bulk-category", a.stockBulkCategory)
	r.Post("/stock/entries", a.stockManualEntry)
	r.Post("/stock/classify", a.stockClassify)

	// Reposição com revisão (a rota antiga POST /stock/replenishment, de handlers.go, continua como está)
	r.Get("/stock/replenishment/suggestions", a.stockReplenishmentSuggestions)
	r.Post("/stock/replenishment/confirm", a.stockReplenishmentConfirm)
}
