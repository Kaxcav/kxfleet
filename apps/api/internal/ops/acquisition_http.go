package ops

import (
	"net/http"

	"github.com/go-chi/chi/v5"

	"kxfleet/api/internal/platform/httpx"
)

type opsP = httpx.Principal

// Handlers finos da aquisição: leem o corpo, chamam o serviço e devolvem o JSON. As regras ficam
// em acquisition_flow.go, acquisition_orders.go e acquisition_view.go.

// acqRun cobre o caso comum: ação sobre uma cotação que devolve o detalhe novo.
func (a *API) acqRun(w http.ResponseWriter, r *http.Request, status int, fn func(p opsP, id string) (any, error)) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	out, err := fn(p, chi.URLParam(r, "id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, status, out)
}

func (a *API) acqBoard(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	q := r.URL.Query()
	items, err := a.svc.ListAcquisitionBoard(r.Context(), p.Scope, AcquisitionBoardFilter{
		Q: q.Get("q"), Owner: q.Get("owner"), Origin: q.Get("origin"), Priority: q.Get("priority"),
		UnitID: q.Get("unit_id"), Phase: q.Get("phase"), ShowCanceled: q.Get("show_canceled") == "1", Oldest: q.Get("order") == "old",
	})
	if err != nil {
		writeServiceError(w, err)
		return
	}
	phases := make([]map[string]string, 0, len(AcquisitionPhases))
	for _, ph := range AcquisitionPhases {
		phases = append(phases, map[string]string{"key": ph.Key, "label": ph.Label})
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "phases": phases})
}

func (a *API) acqResponsibles(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	items, err := a.svc.ListAcquisitionResponsibles(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (a *API) acqOpenServiceOrders(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	items, err := a.svc.ListOpenServiceOrders(r.Context(), p.Scope, r.URL.Query().Get("vehicle_id"), r.URL.Query().Get("q"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (a *API) acqCreateRequest(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in QuoteRequest
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreateQuoteRequest(r.Context(), p.Scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) acqDetail(w http.ResponseWriter, r *http.Request) {
	a.acqRun(w, r, http.StatusOK, func(p opsP, id string) (any, error) {
		return a.svc.GetAcquisitionDetail(r.Context(), p.Scope, id)
	})
}

func (a *API) acqAssume(w http.ResponseWriter, r *http.Request) {
	a.acqRun(w, r, http.StatusOK, func(p opsP, id string) (any, error) {
		return a.svc.SetAcquisitionOwner(r.Context(), p.Scope, id, "", true)
	})
}

func (a *API) acqSetOwner(w http.ResponseWriter, r *http.Request) {
	var in struct {
		UserID string `json:"user_id"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	a.acqRun(w, r, http.StatusOK, func(p opsP, id string) (any, error) {
		return a.svc.SetAcquisitionOwner(r.Context(), p.Scope, id, in.UserID, false)
	})
}

func (a *API) acqLinkServiceOrder(w http.ResponseWriter, r *http.Request) {
	var in struct {
		ServiceOrderID string `json:"service_order_id"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	a.acqRun(w, r, http.StatusOK, func(p opsP, id string) (any, error) {
		return a.svc.LinkAcquisitionServiceOrder(r.Context(), p.Scope, id, in.ServiceOrderID)
	})
}

func (a *API) acqSelection(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Selections []SelectionInput `json:"selections"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	a.acqRun(w, r, http.StatusOK, func(p opsP, id string) (any, error) {
		return a.svc.SetAcquisitionSelection(r.Context(), p.Scope, id, in.Selections)
	})
}

func (a *API) acqClearSelection(w http.ResponseWriter, r *http.Request) {
	a.acqRun(w, r, http.StatusOK, func(p opsP, id string) (any, error) {
		return a.svc.ClearAcquisitionSelection(r.Context(), p.Scope, id)
	})
}

func (a *API) acqSupplierTerms(w http.ResponseWriter, r *http.Request) {
	var in TermsInput
	if !decodeJSON(w, r, &in) {
		return
	}
	a.acqRun(w, r, http.StatusOK, func(p opsP, id string) (any, error) {
		return a.svc.SetSupplierTerms(r.Context(), p.Scope, id, in)
	})
}

func (a *API) acqApprove(w http.ResponseWriter, r *http.Request) {
	a.acqRun(w, r, http.StatusOK, func(p opsP, id string) (any, error) {
		return a.svc.ApproveAcquisition(r.Context(), p.Scope, id)
	})
}

func (a *API) acqRefuse(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Reason string `json:"reason"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	a.acqRun(w, r, http.StatusOK, func(p opsP, id string) (any, error) {
		return a.svc.RefuseAcquisition(r.Context(), p.Scope, id, in.Reason)
	})
}

func (a *API) acqCancel(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Reason string `json:"reason"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	a.acqRun(w, r, http.StatusOK, func(p opsP, id string) (any, error) {
		return a.svc.CancelAcquisition(r.Context(), p.Scope, id, in.Reason)
	})
}

func (a *API) acqReceive(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Items []ReceiveInput `json:"items"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	a.acqRun(w, r, http.StatusOK, func(p opsP, id string) (any, error) {
		return a.svc.ReceiveOrderItems(r.Context(), p.Scope, id, chi.URLParam(r, "orderId"), in.Items)
	})
}

func (a *API) acqReceivePending(w http.ResponseWriter, r *http.Request) {
	a.acqRun(w, r, http.StatusOK, func(p opsP, id string) (any, error) {
		return a.svc.ReceivePendingOrderItems(r.Context(), p.Scope, id, chi.URLParam(r, "orderId"))
	})
}

func (a *API) acqInvoice(w http.ResponseWriter, r *http.Request) {
	var in struct {
		NFNumber string `json:"nf_number"`
		NFKey    string `json:"nf_key"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	a.acqRun(w, r, http.StatusOK, func(p opsP, id string) (any, error) {
		return a.svc.SetOrderInvoice(r.Context(), p.Scope, id, chi.URLParam(r, "orderId"), in.NFNumber, in.NFKey)
	})
}

func (a *API) acqCompleteOrder(w http.ResponseWriter, r *http.Request) {
	a.acqRun(w, r, http.StatusOK, func(p opsP, id string) (any, error) {
		return a.svc.CompleteOrder(r.Context(), p.Scope, id, chi.URLParam(r, "orderId"))
	})
}
