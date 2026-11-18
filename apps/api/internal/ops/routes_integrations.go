package ops

import "github.com/go-chi/chi/v5"

// registerIntegrationRoutes registra as rotas de /v1/ops da área: integrações por webhook (/integrations/**, só administrador).
// Papel mínimo por rota: roleguard.go. Módulo ligado/desligado: access/routes.go.
// Os handlers estão em integration_http.go; o envio, em integration_deliver.go.
func (a *API) registerIntegrationRoutes(r chi.Router) {
	a.registerIntegrationHandlers(r)
}
