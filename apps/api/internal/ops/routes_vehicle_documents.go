package ops

import "github.com/go-chi/chi/v5"

func (a *API) registerVehicleDocumentRoutes(r chi.Router) {
	r.Get("/vehicles/{id}/documents", a.listVehicleDocuments)
	r.Post("/vehicles/{id}/documents/presign", a.presignVehicleDocuments)
	r.Post("/vehicles/{id}/documents/confirm", a.confirmVehicleDocuments)
	r.Delete("/vehicles/{id}/documents/{fileId}", a.deleteVehicleDocument)
}
