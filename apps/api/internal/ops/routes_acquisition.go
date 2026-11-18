package ops

import "github.com/go-chi/chi/v5"

// registerAcquisitionRoutes registra as rotas de /v1/ops da área: aquisição: quadro e lista, aprovação por alçada, pedidos, recebimento.
// Papel mínimo por rota: roleguard.go. Módulo ligado/desligado: access/routes.go.
func (a *API) registerAcquisitionRoutes(r chi.Router) {
	_ = r
}
