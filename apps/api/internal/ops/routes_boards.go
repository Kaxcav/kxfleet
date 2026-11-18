package ops

import "github.com/go-chi/chi/v5"

// registerBoardRoutes registra as rotas de /v1/ops da área: quadro: etapas da empresa, tarefas, etiquetas, data de entrega.
// Papel mínimo por rota: roleguard.go. Módulo ligado/desligado: access/routes.go.
func (a *API) registerBoardRoutes(r chi.Router) {
	_ = r
}
