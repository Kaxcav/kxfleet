package ops

import "github.com/go-chi/chi/v5"

// registerAcquisitionRoutes registra as rotas de /v1/ops da área: aquisição: quadro e lista, aprovação por alçada, pedidos, recebimento.
// Papel mínimo por rota: roleguard.go (GET lê; POST/PUT operam: gestor e administrador). Módulo ligado/desligado:
// access/routes.go (tudo sob /ops/acquisitions/**). Aprovar e recusar exigem ainda ser aprovador do nível.
// Os handlers ficam em acquisition_http.go.
func (a *API) registerAcquisitionRoutes(r chi.Router) {
	r.Get("/acquisitions/board", a.acqBoard)
	r.Get("/acquisitions/responsibles", a.acqResponsibles)
	r.Get("/acquisitions/open-service-orders", a.acqOpenServiceOrders)
	r.Post("/acquisitions/requests", a.acqCreateRequest)
	r.Get("/acquisitions/{id}", a.acqDetail)
	r.Post("/acquisitions/{id}/assume", a.acqAssume)
	r.Put("/acquisitions/{id}/owner", a.acqSetOwner)
	r.Post("/acquisitions/{id}/link-service-order", a.acqLinkServiceOrder)
	r.Put("/acquisitions/{id}/selection", a.acqSelection)
	r.Post("/acquisitions/{id}/selection/clear", a.acqClearSelection)
	r.Put("/acquisitions/{id}/supplier-terms", a.acqSupplierTerms)
	r.Post("/acquisitions/{id}/approve", a.acqApprove)
	r.Post("/acquisitions/{id}/refuse", a.acqRefuse)
	r.Post("/acquisitions/{id}/cancel", a.acqCancel)
	r.Post("/acquisitions/{id}/orders/{orderId}/receive", a.acqReceive)
	r.Post("/acquisitions/{id}/orders/{orderId}/receive-pending", a.acqReceivePending)
	r.Put("/acquisitions/{id}/orders/{orderId}/invoice", a.acqInvoice)
	r.Post("/acquisitions/{id}/orders/{orderId}/complete", a.acqCompleteOrder)
}
