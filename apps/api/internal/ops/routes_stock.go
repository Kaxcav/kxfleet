package ops

import "github.com/go-chi/chi/v5"

// registerStockRoutes registra as rotas de /v1/ops da área: almoxarifado: solicitações, entrega, devolução, transferência.
// Papel mínimo por rota: roleguard.go. Módulo ligado/desligado: access/routes.go.
func (a *API) registerStockRoutes(r chi.Router) {
	_ = r
}
