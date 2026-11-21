package ops

import (
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// stock_handlers.go — rotas do Almoxarifado (registradas em routes_stock.go). Todas leem o
// escopo da empresa do principal; o papel mínimo vem de roleguard.go (GET lê, o resto opera).

// stockScope resolve o escopo ou já responde 401.
func stockScope(w http.ResponseWriter, r *http.Request) (kxdb.Scope, bool) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return kxdb.Scope{}, false
	}
	return p.Scope, true
}

type stockItemIDs struct {
	ItemIDs []string `json:"item_ids"`
}

func (a *API) stockKanban(w http.ResponseWriter, r *http.Request) {
	scope, ok := stockScope(w, r)
	if !ok {
		return
	}
	list, err := a.svc.ListStockKanban(r.Context(), scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"requests": list})
}

func (a *API) stockCreateRequest(w http.ResponseWriter, r *http.Request) {
	scope, ok := stockScope(w, r)
	if !ok {
		return
	}
	var in StockRequestInput
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreateStockRequest(r.Context(), scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) stockGetRequest(w http.ResponseWriter, r *http.Request) {
	scope, ok := stockScope(w, r)
	if !ok {
		return
	}
	out, err := a.svc.GetStockRequest(r.Context(), scope, chi.URLParam(r, "id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

// stockRequestOp monta o handler de uma operação por itens (triagem, separar, entregar...).
func (a *API) stockRequestOp(op func(*Service, *http.Request, kxdb.Scope, string, []string) (StockRequest, error), requireBody bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		scope, ok := stockScope(w, r)
		if !ok {
			return
		}
		var body stockItemIDs
		if requireBody || (r.Body != nil && r.Body != http.NoBody && r.ContentLength != 0) {
			if !decodeJSON(w, r, &body) {
				return
			}
		}
		out, err := op(a.svc, r, scope, chi.URLParam(r, "id"), body.ItemIDs)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, out)
	}
}

func (a *API) stockReconcile(w http.ResponseWriter, r *http.Request) {
	scope, ok := stockScope(w, r)
	if !ok {
		return
	}
	var body struct {
		Items []StockReconcileLine `json:"items"`
	}
	if !decodeJSON(w, r, &body) {
		return
	}
	out, err := a.svc.ReconcileStockRequest(r.Context(), scope, chi.URLParam(r, "id"), body.Items)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) stockCancelRequest(w http.ResponseWriter, r *http.Request) {
	scope, ok := stockScope(w, r)
	if !ok {
		return
	}
	out, err := a.svc.CancelStockRequest(r.Context(), scope, chi.URLParam(r, "id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) stockMovements(w http.ResponseWriter, r *http.Request) {
	scope, ok := stockScope(w, r)
	if !ok {
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	list, err := a.svc.ListStockMovements(r.Context(), scope, r.URL.Query().Get("item_id"), r.URL.Query().Get("request_id"), limit)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"movements": list})
}

func (a *API) stockLookups(w http.ResponseWriter, r *http.Request) {
	scope, ok := stockScope(w, r)
	if !ok {
		return
	}
	out, err := a.svc.StockLookups(r.Context(), scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) stockInventory(w http.ResponseWriter, r *http.Request) {
	scope, ok := stockScope(w, r)
	if !ok {
		return
	}
	items, err := a.svc.ListStockInventory(r.Context(), scope, r.URL.Query().Get("unit_id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (a *API) stockCreateItem(w http.ResponseWriter, r *http.Request) {
	scope, ok := stockScope(w, r)
	if !ok {
		return
	}
	var in NewStockItemInput
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreateStockItemDetailed(r.Context(), scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) stockUpdateItem(w http.ResponseWriter, r *http.Request) {
	scope, ok := stockScope(w, r)
	if !ok {
		return
	}
	var in StockItemPatch
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.UpdateStockItem(r.Context(), scope, chi.URLParam(r, "id"), in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) stockDeleteItem(w http.ResponseWriter, r *http.Request) {
	scope, ok := stockScope(w, r)
	if !ok {
		return
	}
	if err := a.svc.DeleteStockItem(r.Context(), scope, chi.URLParam(r, "id")); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (a *API) stockBulkLocation(w http.ResponseWriter, r *http.Request) {
	scope, ok := stockScope(w, r)
	if !ok {
		return
	}
	var in struct {
		ItemIDs []string `json:"item_ids"`
		Aisle   string   `json:"aisle"`
		Shelf   string   `json:"shelf"`
		Bin     string   `json:"bin"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	n, err := a.svc.BulkStockLocation(r.Context(), scope, in.ItemIDs, in.Aisle, in.Shelf, in.Bin)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"updated": n})
}

func (a *API) stockBulkCategory(w http.ResponseWriter, r *http.Request) {
	scope, ok := stockScope(w, r)
	if !ok {
		return
	}
	var in struct {
		ItemIDs  []string `json:"item_ids"`
		Category string   `json:"category"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	n, err := a.svc.BulkStockCategory(r.Context(), scope, in.ItemIDs, in.Category)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"updated": n})
}

func (a *API) stockClassify(w http.ResponseWriter, r *http.Request) {
	scope, ok := stockScope(w, r)
	if !ok {
		return
	}
	var in struct {
		Apply bool `json:"apply"`
	}
	if r.Body != nil && r.Body != http.NoBody && r.ContentLength != 0 {
		if !decodeJSON(w, r, &in) {
			return
		}
	}
	out, err := a.svc.ClassifyStockParts(r.Context(), scope, in.Apply)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) stockReplenishmentSuggestions(w http.ResponseWriter, r *http.Request) {
	scope, ok := stockScope(w, r)
	if !ok {
		return
	}
	rows, err := a.svc.ListReplenishmentSuggestions(r.Context(), scope, r.URL.Query().Get("unit_id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"rule": ReplenishmentRuleText, "items": rows})
}

func (a *API) stockReplenishmentConfirm(w http.ResponseWriter, r *http.Request) {
	scope, ok := stockScope(w, r)
	if !ok {
		return
	}
	var in ReplenishmentRequestInput
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.CreateReplenishmentAcquisition(r.Context(), scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}

func (a *API) stockManualEntry(w http.ResponseWriter, r *http.Request) {
	scope, ok := stockScope(w, r)
	if !ok {
		return
	}
	var in StockEntryInput
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.ManualStockEntryWithMovement(r.Context(), scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}
