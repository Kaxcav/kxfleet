package ops

import "github.com/go-chi/chi/v5"

// registerFinanceRoutes registra as rotas de /v1/ops da área: conciliação e faturas.
// Papel mínimo por rota: roleguard.go. Módulo ligado/desligado: access/routes.go.
func (a *API) registerFinanceRoutes(r chi.Router) {
	a.financeInternalRoutes(r)
}
