package ops

import (
	"context"
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// preventive_http.go — as rotas de preventiva e de peças (chamadas por registerPreventiveRoutes).

func (a *API) mountPreventiveAndParts(r chi.Router) {
	svc := a.svc
	get := func(path string, fn func(c *call) (any, error)) { r.Get(path, handle(200, fn)) }
	items := func(v any, err error) (any, error) { return map[string]any{"items": v}, err }

	get("/preventive", func(c *call) (any, error) { return svc.PreventiveOverview(c.ctx, c.scope) })
	get("/preventive/overview", func(c *call) (any, error) { return svc.PreventiveOverview(c.ctx, c.scope) })
	get("/preventive/ruler-settings", func(c *call) (any, error) { return svc.GetRulerSettings(c.ctx, c.scope) })
	r.Put("/preventive/ruler-settings", handle(200, func(c *call) (any, error) {
		var in RulerSettings
		if !c.body(&in) {
			return nil, errHandled
		}
		return svc.PutRulerSettings(c.ctx, c.scope, in)
	}))
	r.Post("/preventive/ruler-settings/reset", handle(200, func(c *call) (any, error) { return svc.ResetRulerSettings(c.ctx, c.scope) }))

	get("/preventive/plans", func(c *call) (any, error) { return items(svc.ListPlans(c.ctx, c.scope)) })
	r.Post("/preventive/plans", handle(201, func(c *call) (any, error) {
		var in PlanDetail
		if !c.body(&in) {
			return nil, errHandled
		}
		return svc.CreatePlan(c.ctx, c.scope, in)
	}))
	get("/preventive/plans/{id}", func(c *call) (any, error) { return svc.GetPlan(c.ctx, c.scope, c.id()) })
	r.Put("/preventive/plans/{id}", handle(200, func(c *call) (any, error) {
		var in PlanDetail
		if !c.body(&in) {
			return nil, errHandled
		}
		return svc.UpdatePlan(c.ctx, c.scope, c.id(), in)
	}))
	r.Patch("/preventive/plans/{id}", handle(200, func(c *call) (any, error) {
		en, ok := c.enabled("O plano")
		if !ok {
			return nil, errHandled
		}
		return svc.SetPlanEnabled(c.ctx, c.scope, c.id(), en)
	}))
	r.Post("/preventive/plans/{id}/duplicate", handle(201, func(c *call) (any, error) { return svc.DuplicatePlan(c.ctx, c.scope, c.id()) }))
	r.Delete("/preventive/plans/{id}", handle(200, func(c *call) (any, error) {
		archived, err := svc.DeletePlan(c.ctx, c.scope, c.id())
		return map[string]any{"deleted": true, "archived": archived}, err
	}))

	get("/preventive/calculators", func(c *call) (any, error) { return items(svc.ListCalculators(c.ctx, c.scope)) })
	r.Post("/preventive/calculators", handle(201, func(c *call) (any, error) {
		var in Calculator
		if !c.body(&in) {
			return nil, errHandled
		}
		return svc.CreateCalculator(c.ctx, c.scope, in)
	}))
	get("/preventive/calculators/{id}", func(c *call) (any, error) { return svc.GetCalculator(c.ctx, c.scope, c.id()) })
	r.Put("/preventive/calculators/{id}", handle(200, func(c *call) (any, error) {
		var in Calculator
		if !c.body(&in) {
			return nil, errHandled
		}
		return svc.UpdateCalculator(c.ctx, c.scope, c.id(), in)
	}))
	r.Patch("/preventive/calculators/{id}", handle(200, func(c *call) (any, error) {
		en, ok := c.enabled("O calculador")
		if !ok {
			return nil, errHandled
		}
		return svc.SetCalculatorEnabled(c.ctx, c.scope, c.id(), en)
	}))
	r.Post("/preventive/calculators/{id}/duplicate", handle(201, func(c *call) (any, error) { return svc.DuplicateCalculator(c.ctx, c.scope, c.id()) }))
	r.Delete("/preventive/calculators/{id}", handle(200, func(c *call) (any, error) {
		return map[string]any{"deleted": true}, svc.DeleteCalculator(c.ctx, c.scope, c.id())
	}))
	r.Post("/preventive/calculators/{id}/execute", handle(200, func(c *call) (any, error) {
		run, err := svc.RunCalculator(c.ctx, c.scope, c.id(), "manual")
		return map[string]any{"executed": true, "run": run, "generated_orders": run.OpenedOrders}, err
	}))
	get("/preventive/calculators/{id}/runs", func(c *call) (any, error) { return items(svc.ListCalculatorRuns(c.ctx, c.scope, c.id())) })
	get("/preventive/calculators/{id}/logs", func(c *call) (any, error) {
		q := c.r.URL.Query()
		limit := 0
		for _, ch := range q.Get("limit") {
			if ch < '0' || ch > '9' || limit > 1_000_000 {
				return nil, friendly("Limite inválido.")
			}
			limit = limit*10 + int(ch-'0')
		}
		return items(svc.ListCalculatorLogs(c.ctx, c.scope, c.id(), q.Get("run_id"), q.Get("status"), limit))
	})

	get("/preventive/records", func(c *call) (any, error) {
		return items(svc.ListPreventiveRecords(c.ctx, c.scope, c.r.URL.Query().Get("vehicle_id")))
	})
	saveRecord := func(w http.ResponseWriter, r *http.Request) {
		p, ok := opsPrincipal(w, r)
		if !ok {
			return
		}
		var in PreventiveRecordInput
		if !decodeJSON(w, r, &in) {
			return
		}
		rec, created, err := svc.SavePreventiveRecord(r.Context(), p.Scope, in)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		status := http.StatusOK
		if created {
			status = http.StatusCreated
		}
		writeJSON(w, status, rec)
	}
	r.Post("/preventive/records", saveRecord)
	r.Put("/preventive/records", saveRecord)
	r.Post("/preventive/orders", handle(201, func(c *call) (any, error) {
		var in struct {
			VehicleID   string `json:"vehicle_id"`
			PlanID      string `json:"plan_id"`
			LinkOrderID string `json:"link_order_id"`
		}
		if !c.body(&in) {
			return nil, errHandled
		}
		return svc.CreatePreventiveOrder(c.ctx, c.scope, in.VehicleID, in.PlanID, in.LinkOrderID)
	}))

	// peças
	r.Post("/parts-catalog", handle(201, func(c *call) (any, error) {
		var in PartCatalogItem
		if !c.body(&in) {
			return nil, errHandled
		}
		return svc.SaveNewPartCatalogItem(c.ctx, c.scope, in)
	}))
	r.Patch("/parts-catalog/{id}", handle(200, func(c *call) (any, error) {
		var in PartCatalogPatch
		if !c.body(&in) {
			return nil, errHandled
		}
		return svc.UpdatePartCatalogItem(c.ctx, c.scope, c.id(), in)
	}))
	r.Delete("/parts-catalog/{id}", handle(200, func(c *call) (any, error) {
		return map[string]any{"deleted": true}, svc.DeletePartCatalogItem(c.ctx, c.scope, c.id())
	}))
	get("/parts-catalog/{id}/usage", func(c *call) (any, error) { return svc.PartCatalogUsage(c.ctx, c.scope, c.id()) })
	get("/part-lists", func(c *call) (any, error) { return items(svc.ListPartLists(c.ctx, c.scope)) })
	r.Post("/part-lists", handle(201, func(c *call) (any, error) {
		var in PartListInput
		if !c.body(&in) {
			return nil, errHandled
		}
		return svc.CreatePartList(c.ctx, c.scope, in)
	}))
	get("/part-lists/{id}", func(c *call) (any, error) { return svc.GetPartList(c.ctx, c.scope, c.id()) })
	r.Patch("/part-lists/{id}", handle(200, func(c *call) (any, error) {
		var in PartListInput
		if !c.body(&in) {
			return nil, errHandled
		}
		return svc.UpdatePartList(c.ctx, c.scope, c.id(), in)
	}))
	r.Delete("/part-lists/{id}", handle(200, func(c *call) (any, error) {
		return map[string]any{"deleted": true}, svc.DeletePartList(c.ctx, c.scope, c.id())
	}))
	get("/parts-catalog/requests", func(c *call) (any, error) { return items(svc.ListPartRequests(c.ctx, c.scope)) })
	r.Post("/parts/requests", handle(201, func(c *call) (any, error) {
		var in PartRequestItem
		if !c.body(&in) {
			return nil, errHandled
		}
		return svc.SaveNewPartRequest(c.ctx, c.scope, in)
	}))
	r.Post("/parts/requests/{id}/approve", handle(200, func(c *call) (any, error) { return svc.ApprovePartRequest(c.ctx, c.scope, c.id()) }))
	r.Post("/parts/requests/{id}/reject", handle(200, func(c *call) (any, error) {
		var in struct {
			Reason string `json:"reason"`
		}
		if !c.body(&in) {
			return nil, errHandled
		}
		return svc.RejectPartRequest(c.ctx, c.scope, c.id(), in.Reason)
	}))
	r.Post("/parts/requests/{id}/receive", handle(200, func(c *call) (any, error) { return svc.ReceivePartRequest(c.ctx, c.scope, c.id()) }))
}

// call reúne o que um handler desta área precisa.
type call struct {
	w     http.ResponseWriter
	r     *http.Request
	ctx   context.Context
	scope kxdb.Scope
}

var errHandled = errors.New("já respondido")

func (c *call) id() string { return chi.URLParam(c.r, "id") }

// body lê o corpo JSON; false = já respondeu 400.
func (c *call) body(v any) bool { return decodeJSON(c.w, c.r, v) }

// enabled lê {"enabled": bool}; false = já respondeu 400.
func (c *call) enabled(who string) (bool, bool) {
	var in struct {
		Enabled *bool `json:"enabled"`
	}
	if !c.body(&in) {
		return false, false
	}
	if in.Enabled == nil {
		writeError(c.w, http.StatusBadRequest, who+" precisa ficar ativo ou desativado: informe enabled.")
		return false, false
	}
	return *in.Enabled, true
}

func handle(status int, fn func(c *call) (any, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		p, ok := opsPrincipal(w, r)
		if !ok {
			return
		}
		out, err := fn(&call{w: w, r: r, ctx: r.Context(), scope: p.Scope})
		switch {
		case errors.Is(err, errHandled):
		case err != nil:
			writeServiceError(w, err)
		default:
			writeJSON(w, status, out)
		}
	}
}
