package ops

// finance_http.go — rotas da conciliação e das faturas.
//
// Internas (sob /v1/ops/financial/**, papel por roleguard.go, módulo por access/routes.go):
//
//	GET  /financial/conciliation/pending?workshop_id=&q=      aba «Não conciliados»
//	GET  /financial/conciliation/conciliated?workshop_id=     aba «Conciliados»
//	POST /financial/conciliation/uploads/presign              «Anexar NF» (URL assinada)
//	POST /financial/conciliation                              «Conciliar selecionadas»
//	GET  /financial/bills?status=&workshop_id=                aba «Faturas»
//	GET  /financial/bills/{id}                                detalhe, notas e divergência
//	POST /financial/bills/{id}/pay                            «Marcar como pago»
//	POST /financial/bills/{id}/cancel                         «Cancelar fatura»
//
// Públicas (dentro de /v1/public/ext/os_external/{token}/…, só a oficina do link):
//
//	GET  /conciliation/pending · POST /conciliation/uploads/presign · POST /conciliation
//	GET  /invoices · GET /invoices/{id}

import (
	"context"
	"fmt"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

func (a *API) financeInternalRoutes(r chi.Router) {
	r.Get("/financial/conciliation/pending", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, _ string) {
		v, err := a.svc.ListPendingConciliation(r.Context(), sc, r.URL.Query().Get("workshop_id"), r.URL.Query().Get("q"))
		a.wsRespond(w, http.StatusOK, v, err)
	}))
	r.Get("/financial/conciliation/conciliated", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, _ string) {
		v, err := a.svc.ListConciliated(r.Context(), sc, r.URL.Query().Get("workshop_id"))
		a.wsRespond(w, http.StatusOK, map[string]any{"items": v}, err)
	}))
	r.Post("/financial/conciliation/uploads/presign", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, _ string) {
		var in FinancePresignRequest
		if !decodeJSON(w, r, &in) {
			return
		}
		files, err := a.svc.PresignFinanceFilesInternal(r.Context(), sc, in)
		a.wsRespond(w, http.StatusOK, map[string]any{"files": files}, err)
	}))
	r.Post("/financial/conciliation", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, _ string) {
		var in ConciliateInput
		if !decodeJSON(w, r, &in) {
			return
		}
		v, err := a.svc.ConciliateInternal(r.Context(), sc, in)
		status := http.StatusCreated
		if err == nil && v.Replay {
			status = http.StatusOK
		}
		a.wsRespond(w, status, v, err)
	}))
	r.Get("/financial/bills", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, _ string) {
		v, err := a.svc.ListBills(r.Context(), sc, r.URL.Query().Get("status"), r.URL.Query().Get("workshop_id"))
		a.wsRespond(w, http.StatusOK, map[string]any{"items": v}, err)
	}))
	r.Get("/financial/bills/{id}", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, id string) {
		v, err := a.svc.GetBill(r.Context(), sc, id)
		a.wsRespond(w, http.StatusOK, v, err)
	}))
	r.Post("/financial/bills/{id}/pay", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, id string) {
		v, err := a.svc.PayBill(r.Context(), sc, id)
		a.wsRespond(w, http.StatusOK, v, err)
	}))
	r.Post("/financial/bills/{id}/cancel", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, id string) {
		var in struct {
			Reason string `json:"reason"`
		}
		if !decodeJSON(w, r, &in) {
			return
		}
		v, err := a.svc.CancelBill(r.Context(), sc, id, in.Reason)
		a.wsRespond(w, http.StatusOK, v, err)
	}))
	r.Get("/financial/bills/{id}/files/{fileId}/download", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, id string) {
		dl, err := a.svc.DownloadBillFile(r.Context(), sc, id, chi.URLParam(r, "fileId"))
		if err != nil {
			writeWorkshopError(w, err)
			return
		}
		w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", dl.Filename))
		if dl.RedirectURL != "" {
			http.Redirect(w, r, dl.RedirectURL, http.StatusFound)
			return
		}
		if dl.ContentType != "" {
			w.Header().Set("Content-Type", dl.ContentType)
		}
		w.Header().Set("Content-Length", strconv.Itoa(len(dl.Body)))
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(dl.Body)
	}))
	r.Get("/financial/service-orders", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, _ string) {
		orders, err := a.svc.ListInvoiceServiceOrders(r.Context(), sc)
		a.wsRespond(w, http.StatusOK, map[string]any{"items": orders}, err)
	}))
	r.Get("/financial/manual-invoices", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, _ string) {
		items, err := a.svc.ListManualInvoices(r.Context(), sc)
		a.wsRespond(w, http.StatusOK, map[string]any{"items": items}, err)
	}))
	r.Post("/financial/manual-invoices", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, _ string) {
		var in FinancialInvoice
		if !decodeJSON(w, r, &in) {
			return
		}
		out, err := a.svc.CreateManualInvoice(r.Context(), sc, in)
		a.wsRespond(w, http.StatusCreated, out, err)
	}))
	r.Post("/financial/invoices/{id}/review", a.wsInternal(func(w http.ResponseWriter, r *http.Request, sc kxdb.Scope, id string) {
		var in struct {
			Action string `json:"action"`
			Note   string `json:"note"`
		}
		if !decodeJSON(w, r, &in) {
			return
		}
		out, err := a.svc.ReviewManualInvoice(r.Context(), sc, id, in.Action, in.Note)
		a.wsRespond(w, http.StatusOK, out, err)
	}))
}

func (a *API) financePublicRoutes(r chi.Router) {
	r.Get("/conciliation/pending", a.wsPublic(func(w http.ResponseWriter, r *http.Request, token string) {
		v, err := a.svc.ListPendingConciliationPublic(r.Context(), token, r.URL.Query().Get("q"))
		a.wsRespond(w, http.StatusOK, v, err)
	}))
	r.Post("/conciliation/uploads/presign", a.wsPublic(func(w http.ResponseWriter, r *http.Request, token string) {
		var in FinancePresignRequest
		if !decodePublicJSON(w, r, &in) {
			return
		}
		files, err := a.svc.PresignFinanceFilesPublic(r.Context(), token, in)
		a.wsRespond(w, http.StatusOK, map[string]any{"files": files}, err)
	}))
	r.Post("/conciliation", a.wsPublic(func(w http.ResponseWriter, r *http.Request, token string) {
		var in ConciliateInput
		if !decodePublicJSON(w, r, &in) {
			return
		}
		v, err := a.svc.ConciliatePublic(r.Context(), token, in)
		status := http.StatusCreated
		if err == nil && v.Replay {
			status = http.StatusOK
		}
		a.wsRespond(w, status, v, err)
	}))
	r.Get("/invoices", a.wsPublic(func(w http.ResponseWriter, r *http.Request, token string) {
		v, err := a.svc.ListBillsPublic(r.Context(), token, r.URL.Query().Get("status"))
		a.wsRespond(w, http.StatusOK, map[string]any{"items": v}, err)
	}))
	r.Get("/invoices/{id}", a.wsPublic(func(w http.ResponseWriter, r *http.Request, token string) {
		v, err := a.svc.GetBillPublic(r.Context(), token, chi.URLParam(r, "id"))
		a.wsRespond(w, http.StatusOK, v, err)
	}))
}

// ---------------------------------------------------------------------------------
// Públicas: só a oficina do link, na empresa do link

// financeCenterOf devolve a oficina da O.S. do link. Sem oficina, o link não vale para isto.
func financeCenterOf(ctx context.Context, tx pgx.Tx, orderID string) (string, error) {
	var center string
	if err := tx.QueryRow(ctx, `select coalesce(workshop_id::text,'') from service_orders where id = $1::uuid`, orderID).Scan(&center); err != nil {
		return "", mapNoRows(err)
	}
	if center == "" {
		return "", ErrNotFound
	}
	return center, nil
}

func (s *Service) ListPendingConciliationPublic(ctx context.Context, token, search string) (PendingResult, error) {
	var out PendingResult
	err := s.withWorkshopLink(ctx, token, func(tx pgx.Tx, l wsLink, _ kxdb.Scope) error {
		center, err := financeCenterOf(ctx, tx, l.OrderID)
		if err != nil {
			return err
		}
		out, err = s.listPending(ctx, tx, center, search)
		return err
	})
	return out, err
}

func (s *Service) PresignFinanceFilesPublic(ctx context.Context, token string, req FinancePresignRequest) ([]PresignedWorkshopFile, error) {
	var out []PresignedWorkshopFile
	err := s.withWorkshopLink(ctx, token, func(tx pgx.Tx, l wsLink, scope kxdb.Scope) error {
		center, err := financeCenterOf(ctx, tx, l.OrderID)
		if err != nil {
			return err
		}
		out, err = s.presignFinanceFiles(ctx, tx, scope, center, "workshop", req)
		return err
	})
	return out, err
}

func (s *Service) ConciliatePublic(ctx context.Context, token string, in ConciliateInput) (ConciliateResult, error) {
	var out ConciliateResult
	err := s.withWorkshopLink(ctx, token, func(tx pgx.Tx, l wsLink, scope kxdb.Scope) error {
		center, err := financeCenterOf(ctx, tx, l.OrderID)
		if err != nil {
			return err
		}
		in.ServiceCenterID = "" // na rota pública a oficina é sempre a do link
		out, err = s.conciliate(ctx, tx, conciliateCtx{scope: scope, via: "workshop", centerID: center}, in)
		return err
	})
	return out, err
}

func (s *Service) ListBillsPublic(ctx context.Context, token, status string) ([]BillRow, error) {
	var out []BillRow
	err := s.withWorkshopLink(ctx, token, func(tx pgx.Tx, l wsLink, _ kxdb.Scope) error {
		center, err := financeCenterOf(ctx, tx, l.OrderID)
		if err != nil {
			return err
		}
		out, err = s.listBills(ctx, tx, status, center, true)
		return err
	})
	return out, err
}

func (s *Service) GetBillPublic(ctx context.Context, token, id string) (BillDetail, error) {
	id, err := parseID(id)
	if err != nil {
		return BillDetail{}, ErrNotFound
	}
	var out BillDetail
	err = s.withWorkshopLink(ctx, token, func(tx pgx.Tx, l wsLink, _ kxdb.Scope) error {
		center, err := financeCenterOf(ctx, tx, l.OrderID)
		if err != nil {
			return err
		}
		out, err = s.loadBill(ctx, tx, id, center, true)
		return err
	})
	return out, err
}
