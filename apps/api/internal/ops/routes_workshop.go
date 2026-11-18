package ops

import "github.com/go-chi/chi/v5"

// registerWorkshopRoutes registra as rotas de /v1/ops da área: fluxo da oficina pelo link: envio do link, diagnóstico, regulação, execução, finalização.
// Papel mínimo por rota: roleguard.go. Módulo ligado/desligado: access/routes.go.
func (a *API) registerWorkshopRoutes(r chi.Router) {
	_ = r
}

// registerWorkshopPublicRoutes registra as sub-rotas públicas do portal da oficina,
// já dentro de /v1/public/ext/{scope}/{token} (limites por IP e por token aplicados).
func (a *API) registerWorkshopPublicRoutes(r chi.Router) {
	_ = r
}
