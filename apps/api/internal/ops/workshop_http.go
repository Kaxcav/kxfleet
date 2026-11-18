package ops

// workshop_http.go — handlers HTTP do fluxo da oficina: rotas internas (/v1/ops, com papel e módulo
// por roleguard.go e access/routes.go) e públicas (/v1/public/ext/os_external/{token}/…, com limite por
// IP e por token aplicado pelo roteador). Toda rota pública responde igual (404) para link inexistente,
// vencido, cancelado ou de outro escopo.

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// ---------------------------------------------------------------------------------
// Internas

func decodeOptionalJSON(w http.ResponseWriter, r *http.Request, target any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	err := json.NewDecoder(r.Body).Decode(target)
	if err != nil && !errors.Is(err, io.EOF) {
		writeError(w, http.StatusBadRequest, "ops: JSON inválido")
		return false
	}
	return true
}

func (a *API) wsInternal(fn func(w http.ResponseWriter, r *http.Request, scope kxdb.Scope, id string)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		p, ok := opsPrincipal(w, r)
		if !ok {
			return
		}
		fn(w, r, p.Scope, chi.URLParam(r, "id"))
	}
}

func (a *API) wsRespond(w http.ResponseWriter, status int, v any, err error) {
	if err != nil {
		writeWorkshopError(w, err)
		return
	}
	writeJSON(w, status, v)
}

func (a *API) workshopInternalRoutes(r chi.Router) {
	r.Get("/service-orders/{id}/workshop", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, id string) {
		v, err := a.svc.GetWorkshopView(r.Context(), sc, id)
		a.wsRespond(w, http.StatusOK, v, err)
	}))
	r.Get("/service-orders/{id}/workshop-link", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, id string) {
		v, err := a.svc.GetWorkshopLinkSituation(r.Context(), sc, id)
		a.wsRespond(w, http.StatusOK, v, err)
	}))
	issue := func(resend bool) http.HandlerFunc {
		return a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, id string) {
			var in IssueWorkshopLinkInput
			if !decodeOptionalJSON(w, r, &in) {
				return
			}
			v, err := a.svc.IssueWorkshopLink(r.Context(), sc, id, in, resend)
			a.wsRespond(w, http.StatusCreated, v, err)
		})
	}
	r.Post("/service-orders/{id}/workshop-link", issue(false))
	r.Post("/service-orders/{id}/workshop-link/resend", issue(true))
	r.Post("/service-orders/{id}/workshop-link/cancel", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, id string) {
		v, err := a.svc.CancelWorkshopLink(r.Context(), sc, id)
		a.wsRespond(w, http.StatusOK, v, err)
	}))

	r.Put("/service-orders/{id}/regulation/items/{itemId}", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, id string) {
		var in struct {
			Decision string `json:"decision"`
			Reason   string `json:"reason"`
		}
		if !decodeJSON(w, r, &in) {
			return
		}
		v, err := a.svc.SetRegulationDecision(r.Context(), sc, id, chi.URLParam(r, "itemId"), in.Decision, in.Reason)
		a.wsRespond(w, http.StatusOK, v, err)
	}))
	r.Post("/service-orders/{id}/regulation/accept-all", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, id string) {
		v, err := a.svc.AcceptAllRegulation(r.Context(), sc, id)
		a.wsRespond(w, http.StatusOK, v, err)
	}))
	r.Post("/service-orders/{id}/regulation/confirm", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, id string) {
		v, err := a.svc.ConfirmRegulation(r.Context(), sc, id)
		a.wsRespond(w, http.StatusOK, v, err)
	}))
	r.Post("/service-orders/{id}/regulation/requote", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, id string) {
		var in RequoteInput
		if !decodeJSON(w, r, &in) {
			return
		}
		v, err := a.svc.RequestRequote(r.Context(), sc, id, in)
		a.wsRespond(w, http.StatusOK, v, err)
	}))

	r.Get("/service-orders/{id}/chat", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, id string) {
		msgs, err := a.svc.ListWorkshopChatInternal(r.Context(), sc, id)
		a.wsRespond(w, http.StatusOK, map[string]any{"messages": msgs}, err)
	}))
	r.Post("/service-orders/{id}/chat", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, id string) {
		var in struct {
			Text              string `json:"text"`
			VisibleToWorkshop bool   `json:"visible_to_workshop"`
		}
		if !decodeJSON(w, r, &in) {
			return
		}
		m, err := a.svc.PostWorkshopChatInternal(r.Context(), sc, id, in.Text, in.VisibleToWorkshop)
		a.wsRespond(w, http.StatusCreated, m, err)
	}))
	r.Post("/service-orders/{id}/workshop-feedback", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, id string) {
		var in struct {
			Stars   int    `json:"stars"`
			Comment string `json:"comment"`
		}
		if !decodeJSON(w, r, &in) {
			return
		}
		v, err := a.svc.RateWorkshop(r.Context(), sc, id, in.Stars, in.Comment)
		a.wsRespond(w, http.StatusOK, v, err)
	}))

	r.Get("/service-centers/{id}", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, id string) {
		v, err := a.svc.GetWorkshopCenter(r.Context(), sc, id)
		a.wsRespond(w, http.StatusOK, v, err)
	}))
	r.Patch("/service-centers/{id}", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, id string) {
		var patch map[string]json.RawMessage
		if !decodeJSON(w, r, &patch) {
			return
		}
		v, err := a.svc.PatchWorkshopCenter(r.Context(), sc, id, patch)
		a.wsRespond(w, http.StatusOK, v, err)
	}))
}

// ---------------------------------------------------------------------------------
// Públicas

func decodePublicJSON(w http.ResponseWriter, r *http.Request, target any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 512<<10)
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(target); err != nil {
		writeError(w, http.StatusBadRequest, "Pedido inválido. Confira os dados e tente de novo.")
		return false
	}
	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		writeError(w, http.StatusBadRequest, "Pedido inválido. Confira os dados e tente de novo.")
		return false
	}
	return true
}

// wsPublic só atende o escopo os_external; qualquer outro responde como link inexistente.
func (a *API) wsPublic(fn func(w http.ResponseWriter, r *http.Request, token string)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if chi.URLParam(r, "scope") != "os_external" {
			writeServiceError(w, ErrNotFound)
			return
		}
		fn(w, r, chi.URLParam(r, "token"))
	}
}

// GetWorkshopPublicState devolve o estado do atendimento para a oficina e carimba a primeira abertura.
func (s *Service) GetWorkshopPublicState(ctx context.Context, token string) (WorkshopPublicView, error) {
	var out WorkshopPublicView
	err := s.withWorkshopLink(ctx, token, func(tx pgx.Tx, l wsLink, _ kxdb.Scope) error {
		var expires time.Time
		if err := tx.QueryRow(ctx, `update service_order_links set first_opened_at = coalesce(first_opened_at, now()) where id = $1::uuid returning expires_at`, l.ID).Scan(&expires); err != nil {
			return err
		}
		st, err := s.loadWorkshopState(ctx, tx, l.OrderID)
		if err != nil {
			return err
		}
		out = st.publicView(expires)
		return nil
	})
	return out, err
}

func (a *API) workshopPublicRoutes(r chi.Router) {
	r.Get("/state", a.wsPublic(func(w http.ResponseWriter, r *http.Request, token string) {
		v, err := a.svc.GetWorkshopPublicState(r.Context(), token)
		a.wsRespond(w, http.StatusOK, v, err)
	}))
	r.Put("/diagnostic/draft", a.wsPublic(func(w http.ResponseWriter, r *http.Request, token string) {
		var in DiagnosticInput
		if !decodePublicJSON(w, r, &in) {
			return
		}
		at, err := a.svc.SaveWorkshopDraft(r.Context(), token, in)
		a.wsRespond(w, http.StatusOK, map[string]any{"saved": true, "updated_at": at.UTC().Format(time.RFC3339)}, err)
	}))
	r.Post("/diagnostic/submit", a.wsPublic(func(w http.ResponseWriter, r *http.Request, token string) {
		var in DiagnosticInput
		if !decodePublicJSON(w, r, &in) {
			return
		}
		v, err := a.svc.SubmitWorkshopDiagnostic(r.Context(), token, in)
		a.wsRespond(w, http.StatusOK, v, err)
	}))
	r.Post("/appointments", a.wsPublic(func(w http.ResponseWriter, r *http.Request, token string) {
		var in AddWorkshopAppointmentInput
		if !decodePublicJSON(w, r, &in) {
			return
		}
		v, err := a.svc.AddWorkshopAppointment(r.Context(), token, in)
		a.wsRespond(w, http.StatusCreated, v, err)
	}))
	r.Post("/uploads/presign", a.wsPublic(func(w http.ResponseWriter, r *http.Request, token string) {
		var in PresignRequest
		if !decodePublicJSON(w, r, &in) {
			return
		}
		files, err := a.svc.PresignWorkshopFiles(r.Context(), token, in)
		a.wsRespond(w, http.StatusOK, map[string]any{"files": files}, err)
	}))
	r.Post("/execution/items/{itemId}/executed", a.wsPublic(func(w http.ResponseWriter, r *http.Request, token string) {
		var in MarkExecutedInput
		if !decodePublicJSON(w, r, &in) {
			return
		}
		v, err := a.svc.MarkWorkshopItemExecuted(r.Context(), token, chi.URLParam(r, "itemId"), in)
		a.wsRespond(w, http.StatusOK, v, err)
	}))
	r.Post("/execution/mark-all", a.wsPublic(func(w http.ResponseWriter, r *http.Request, token string) {
		v, err := a.svc.MarkAllWorkshopItemsExecuted(r.Context(), token)
		a.wsRespond(w, http.StatusOK, v, err)
	}))
	r.Post("/complementary/submit", a.wsPublic(func(w http.ResponseWriter, r *http.Request, token string) {
		var in ComplementaryInput
		if !decodePublicJSON(w, r, &in) {
			return
		}
		v, err := a.svc.SubmitWorkshopComplementary(r.Context(), token, in)
		a.wsRespond(w, http.StatusOK, v, err)
	}))
	r.Post("/finalize", a.wsPublic(func(w http.ResponseWriter, r *http.Request, token string) {
		var in FinalizeInput
		if !decodePublicJSON(w, r, &in) {
			return
		}
		v, err := a.svc.FinalizeWorkshopServices(r.Context(), token, in)
		a.wsRespond(w, http.StatusOK, v, err)
	}))
	r.Get("/chat", a.wsPublic(func(w http.ResponseWriter, r *http.Request, token string) {
		msgs, err := a.svc.ListWorkshopChat(r.Context(), token)
		a.wsRespond(w, http.StatusOK, map[string]any{"messages": msgs}, err)
	}))
	r.Post("/chat", a.wsPublic(func(w http.ResponseWriter, r *http.Request, token string) {
		var in struct {
			Text string `json:"text"`
		}
		if !decodePublicJSON(w, r, &in) {
			return
		}
		m, err := a.svc.PostWorkshopMessage(r.Context(), token, in.Text)
		a.wsRespond(w, http.StatusCreated, m, err)
	}))
}
