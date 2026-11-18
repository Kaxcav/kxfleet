package ops

import "github.com/go-chi/chi/v5"

// registerSetupRoutes registra as rotas de /v1/ops da área: configurações de manutenção e suprimentos (/setup/**, só administrador grava).
// Papel mínimo por rota: roleguard.go. Módulo ligado/desligado: access/routes.go.
func (a *API) registerSetupRoutes(r chi.Router) {
	_ = r
}
