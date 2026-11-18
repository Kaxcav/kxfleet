package ops

import "github.com/go-chi/chi/v5"

// registerPreventiveRoutes registra as rotas de /v1/ops da área: preventiva e peças: réguas, planos, calculadores, listas de peças.
// Papel mínimo por rota: roleguard.go. Módulo ligado/desligado: access/routes.go.
func (a *API) registerPreventiveRoutes(r chi.Router) {
	_ = r
}
