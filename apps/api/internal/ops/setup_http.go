package ops

// setup_http.go — handlers de /v1/ops/setup/** e do leilão da O.S. (formato em docs/frentes/relatorios/configuracoes.md).

import (
	"context"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// setupScope resolve o principal e devolve o escopo da empresa.
func setupScope(w http.ResponseWriter, r *http.Request) (kxdb.Scope, bool) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return kxdb.Scope{}, false
	}
	return p.Scope, true
}

// FormOption é um formulário publicado da empresa.
type FormOption struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// ListPublishedForms lista os formulários ativos com versão publicada (para escolher o de tratativa).
func (s *Service) ListPublishedForms(ctx_ context.Context, scope kxdb.Scope) ([]FormOption, error) {
	out := []FormOption{}
	err := s.pools.WithRequestTx(ctx_, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx_, `select id::text, name from checklist_templates where status = 'active' and current_version > 0 order by lower(name), id`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var f FormOption
			if err := rows.Scan(&f.ID, &f.Name); err != nil {
				return err
			}
			out = append(out, f)
		}
		return rows.Err()
	})
	return out, err
}

func (a *API) registerSetupHandlers(r chi.Router) {
	// ----- O.S. -----
	r.Get("/setup/service-orders", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		out, err := a.svc.GetOSSetup(r.Context(), sc)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, out)
	})
	r.Put("/setup/service-orders", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		var in OSSetupInput
		if !decodeJSON(w, r, &in) {
			return
		}
		out, created, err := a.svc.PutOSSetup(r.Context(), sc, in)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		msg := "Configuração atualizada com sucesso!"
		if created {
			msg = "Configuração criada com sucesso!"
		}
		writeJSON(w, http.StatusOK, map[string]any{"setup": out, "created": created, "message": msg})
	})
	r.Get("/setup/service-orders/forms", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		items, err := a.svc.ListPublishedForms(r.Context(), sc)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"items": items})
	})
	r.Get("/setup/service-orders/levels", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		crit, compl, err := a.svc.ListSetupLevels(r.Context(), sc)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"criticalities": crit, "complexities": compl})
	})
	r.Get("/setup/service-orders/categories", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		items, err := a.svc.ListSetupCategories(r.Context(), sc, r.URL.Query().Get("active") == "1")
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"items": items})
	})
	r.Post("/setup/service-orders/categories", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		var raw struct {
			Name  string `json:"name"`
			Color string `json:"color"`
		}
		if !decodeJSON(w, r, &raw) {
			return
		}
		out, err := a.svc.CreateSetupCategory(r.Context(), sc, raw.Name, raw.Color)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, out)
	})
	r.Post("/setup/service-orders/categories/defaults", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		n, err := a.svc.SeedCommonCategories(r.Context(), sc)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		items, err := a.svc.ListSetupCategories(r.Context(), sc, false)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"created": n, "items": items})
	})
	r.Patch("/setup/service-orders/categories/{id}", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		var in CategoryPatch
		if !decodeJSON(w, r, &in) {
			return
		}
		out, err := a.svc.UpdateSetupCategory(r.Context(), sc, chi.URLParam(r, "id"), in)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, out)
	})
	r.Delete("/setup/service-orders/categories/{id}", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		if err := a.svc.DeleteSetupCategory(r.Context(), sc, chi.URLParam(r, "id")); err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	})
	r.Put("/setup/service-orders/categories/{id}/rule", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		var in CategoryRuleInput
		if !decodeJSON(w, r, &in) {
			return
		}
		out, err := a.svc.PutCategoryRule(r.Context(), sc, chi.URLParam(r, "id"), in)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, out)
	})

	// ----- leilão (fora de /setup: gestor aceita) -----
	r.Get("/service-orders/{id}/auction", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		out, err := a.svc.GetAuction(r.Context(), sc, chi.URLParam(r, "id"))
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, out)
	})
	r.Post("/service-orders/{id}/auction/accept", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		out, err := a.svc.AcceptAuction(r.Context(), sc, chi.URLParam(r, "id"))
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, out)
	})

	// ----- Lista de Serviços -----
	r.Get("/setup/services", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		items, err := a.svc.ListServices(r.Context(), sc, r.URL.Query().Get("q"))
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"items": items})
	})
	r.Post("/setup/services", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		var in CatalogServiceInput
		if !decodeJSON(w, r, &in) {
			return
		}
		out, err := a.svc.CreateService(r.Context(), sc, in)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, out)
	})
	r.Put("/setup/services/{id}", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		var in CatalogServiceInput
		if !decodeJSON(w, r, &in) {
			return
		}
		out, err := a.svc.UpdateService(r.Context(), sc, chi.URLParam(r, "id"), in)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, out)
	})
	r.Delete("/setup/services/{id}", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		if err := a.svc.DeleteService(r.Context(), sc, chi.URLParam(r, "id")); err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	})

	// ----- Condições de pagamento -----
	r.Get("/setup/payment-terms", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		items, err := a.svc.ListPaymentTerms(r.Context(), sc)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"items": items})
	})
	r.Post("/setup/payment-terms", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		var in PaymentTermInput
		if !decodeJSON(w, r, &in) {
			return
		}
		out, err := a.svc.CreatePaymentTerm(r.Context(), sc, in)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, out)
	})
	r.Put("/setup/payment-terms/{id}", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		var in PaymentTermInput
		if !decodeJSON(w, r, &in) {
			return
		}
		out, err := a.svc.UpdatePaymentTerm(r.Context(), sc, chi.URLParam(r, "id"), in)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, out)
	})
	r.Delete("/setup/payment-terms/{id}", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		if err := a.svc.DeletePaymentTerm(r.Context(), sc, chi.URLParam(r, "id")); err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	})

	// ----- níveis de aprovação (flow: acquisition | external-maintenance) -----
	flowOf := func(r *http.Request) string {
		if f := chi.URLParam(r, "flow"); f == "external-maintenance" {
			return "external_maintenance"
		} else {
			return f
		}
	}
	r.Get("/setup/approval/{flow}", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		items, err := a.svc.ApprovalLevels(r.Context(), sc, flowOf(r))
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"levels": items})
	})
	r.Put("/setup/approval/{flow}", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		var in struct {
			Levels []ApprovalLevel `json:"levels"`
		}
		if !decodeJSON(w, r, &in) {
			return
		}
		items, err := a.svc.PutApprovalLevels(r.Context(), sc, flowOf(r), in.Levels)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"levels": items})
	})

	// ----- compradores -----
	r.Get("/setup/acquisition/buyers", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		items, err := a.svc.ListBuyers(r.Context(), sc)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"items": items})
	})
	r.Put("/setup/acquisition/buyers", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		var in struct {
			Items []Buyer `json:"items"`
		}
		if !decodeJSON(w, r, &in) {
			return
		}
		items, err := a.svc.PutBuyers(r.Context(), sc, in.Items)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"items": items})
	})

	// ----- almoxarifado: informações do ativo -----
	r.Get("/setup/stock/asset-fields", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		items, err := a.svc.StockAssetFields(r.Context(), sc)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"selected": items, "options": AssetFieldOptions, "max": maxStockAssetFields})
	})
	r.Put("/setup/stock/asset-fields", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		var in struct {
			Fields []string `json:"fields"`
		}
		if !decodeJSON(w, r, &in) {
			return
		}
		items, err := a.svc.PutStockAssetFields(r.Context(), sc, in.Fields)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"selected": items, "options": AssetFieldOptions, "max": maxStockAssetFields})
	})
}
