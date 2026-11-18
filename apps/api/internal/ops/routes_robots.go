package ops

import "github.com/go-chi/chi/v5"

// registerRobotRoutes registra as rotas de /v1/ops da área: robôs: gatilhos por evento e agenda, condições, ações, histórico.
// Papel mínimo por rota: roleguard.go. Módulo ligado/desligado: access/routes.go.
func (a *API) registerRobotRoutes(r chi.Router) {
	_ = r
}
