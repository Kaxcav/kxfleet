package ops

import "github.com/go-chi/chi/v5"

// registerWorkshopRoutes registra as rotas de /v1/ops da área: fluxo da oficina pelo link: envio do link, diagnóstico, regulação, execução, finalização.
// Papel mínimo por rota: roleguard.go. Módulo ligado/desligado: access/routes.go.
// Os handlers estão em workshop_http.go.
func (a *API) registerWorkshopRoutes(r chi.Router) {
	a.workshopInternalRoutes(r)
}

// registerWorkshopPublicRoutes registra as sub-rotas públicas do portal da oficina,
// já dentro de /v1/public/ext/{scope}/{token} (limites por IP e por token aplicados).
// O portão da Central de controle só cobre /{scope}/{token}; as sub-rotas conferem a chave
// saida.portais_externos por conta própria (workshop_links.go, resolveWorkshopLink).
func (a *API) registerWorkshopPublicRoutes(r chi.Router) {
	a.workshopPublicRoutes(r)
	a.financePublicRoutes(r) // conciliar e faturas da oficina (finance_http.go)
}
