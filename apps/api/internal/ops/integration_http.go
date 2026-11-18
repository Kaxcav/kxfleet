package ops

// integration_http.go — rotas de /v1/ops/integrations/** (só administrador grava; ver roleguard.go).

import (
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
)

// IntegrationPolicyView é a política de entrega mostrada na tela (os valores vêm das constantes que o servidor aplica).
type IntegrationPolicyView struct {
	MaxAttempts      int      `json:"max_attempts"`
	Backoff          []string `json:"backoff"`
	TimeoutSeconds   int      `json:"timeout_seconds"`
	RetentionDays    int      `json:"retention_days"`
	RatePerMinute    int      `json:"rate_per_minute"`
	MaxIntegrations  int      `json:"max_integrations"`
	MaxResponseBytes int      `json:"max_response_bytes"`
}

// IntegrationOptions é o que a tela precisa para montar o formulário.
type IntegrationOptions struct {
	Events []IntegrationEventDef `json:"events"`
	Policy IntegrationPolicyView `json:"policy"`
}

func integrationOptions() IntegrationOptions {
	wait := make([]string, 0, len(integrationBackoff))
	for _, d := range integrationBackoff {
		wait = append(wait, d.String())
	}
	return IntegrationOptions{
		Events: integrationEvents,
		Policy: IntegrationPolicyView{
			MaxAttempts: integrationMaxAttempts, Backoff: wait, TimeoutSeconds: int(integrationSendTimeout.Seconds()),
			RetentionDays: integrationRetentionDays, RatePerMinute: integrationRatePerMinute,
			MaxIntegrations: integrationMaxPerTenant, MaxResponseBytes: integrationMaxResponse,
		},
	}
}

func (a *API) registerIntegrationHandlers(r chi.Router) {
	r.Get("/integrations", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		items, err := a.svc.ListIntegrations(r.Context(), sc)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"items": items})
	})
	r.Get("/integrations/options", func(w http.ResponseWriter, r *http.Request) {
		if _, ok := setupScope(w, r); !ok {
			return
		}
		writeJSON(w, http.StatusOK, integrationOptions())
	})
	r.Post("/integrations", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		var in IntegrationInput
		if !decodeJSON(w, r, &in) {
			return
		}
		v, secret, err := a.svc.CreateIntegration(r.Context(), sc, in)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{"integration": v, "secret": secret})
	})
	r.Get("/integrations/{id}", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		v, err := a.svc.GetIntegration(r.Context(), sc, chi.URLParam(r, "id"))
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"integration": v})
	})
	r.Put("/integrations/{id}", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		var in IntegrationInput
		if !decodeJSON(w, r, &in) {
			return
		}
		v, err := a.svc.UpdateIntegration(r.Context(), sc, chi.URLParam(r, "id"), in)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"integration": v})
	})
	r.Delete("/integrations/{id}", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		if err := a.svc.DeleteIntegration(r.Context(), sc, chi.URLParam(r, "id")); err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
	})
	r.Post("/integrations/{id}/rotate-secret", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		v, secret, err := a.svc.RotateIntegrationSecret(r.Context(), sc, chi.URLParam(r, "id"))
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"integration": v, "secret": secret})
	})
	r.Post("/integrations/{id}/test", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		d, err := a.svc.SendIntegrationTest(r.Context(), sc, chi.URLParam(r, "id"))
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{"delivery": d})
	})
	r.Get("/integrations/{id}/deliveries", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
		page, err := a.svc.ListDeliveries(r.Context(), sc, chi.URLParam(r, "id"), r.URL.Query().Get("status"), offset)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, page)
	})
	r.Get("/integrations/{id}/deliveries/{deliveryId}", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		d, err := a.svc.GetDelivery(r.Context(), sc, chi.URLParam(r, "id"), chi.URLParam(r, "deliveryId"))
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"delivery": d})
	})
	r.Post("/integrations/{id}/deliveries/{deliveryId}/resend", func(w http.ResponseWriter, r *http.Request) {
		sc, ok := setupScope(w, r)
		if !ok {
			return
		}
		d, err := a.svc.ResendDelivery(r.Context(), sc, chi.URLParam(r, "id"), chi.URLParam(r, "deliveryId"))
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"delivery": d})
	})
}
