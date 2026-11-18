package ops

import "github.com/go-chi/chi/v5"

// registerSetupRoutes registra as rotas de /v1/ops da área: configurações de manutenção e suprimentos (/setup/**, só administrador grava).
// Papel mínimo por rota: roleguard.go. Módulo ligado/desligado: access/routes.go.
// Os handlers estão em setup_http.go. O leilão da O.S. (/service-orders/{id}/auction[/accept]) fica fora
// de /setup para o gestor poder aceitar.
func (a *API) registerSetupRoutes(r chi.Router) {
	a.registerSetupHandlers(r)
}
