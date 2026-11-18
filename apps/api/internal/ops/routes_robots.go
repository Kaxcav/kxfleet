package ops

import (
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
)

// registerRobotRoutes registra as rotas de /v1/ops da área: robôs: gatilhos por evento e agenda, condições, ações, histórico.
// Papel mínimo por rota: roleguard.go (GET lê; o resto é de gestor). Módulo ligado/desligado:
// access/routes.go (/ops/robots/** exige mod.orquestrador; executar exige também auto.robos).
// GET/POST /robots, /robots/{id}/execute e /robots/{id}/toggle continuam em handlers.go.
func (a *API) registerRobotRoutes(r chi.Router) {
	r.Get("/robots/catalog", a.robotCatalog)
	r.Get("/robots/templates", a.robotTemplates)
	r.Get("/robots/activities", a.listRobotActivities)
	r.Get("/robots/activities/{id}", a.getRobotActivity)
	r.Get("/robots/{id}", a.getRobot)
	r.Patch("/robots/{id}", a.patchRobot)
	r.Delete("/robots/{id}", a.deleteRobot)
	r.Post("/robots/{id}/duplicate", a.duplicateRobot)
}

func (a *API) robotCatalog(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	out, err := a.svc.RobotCatalog(r.Context(), p.Scope)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) robotTemplates(w http.ResponseWriter, r *http.Request) {
	if _, ok := opsPrincipal(w, r); !ok {
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": RobotTemplates()})
}

func (a *API) listRobotActivities(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	offset, _ := strconv.Atoi(q.Get("offset"))
	items, total, err := a.svc.ListRobotActivities(r.Context(), p.Scope, RobotActivityFilter{
		RobotID: q.Get("robot_id"), Status: q.Get("status"), TriggerType: q.Get("trigger_type"), Limit: limit, Offset: offset})
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "total": total})
}

func (a *API) getRobotActivity(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	out, err := a.svc.GetRobotActivity(r.Context(), p.Scope, chi.URLParam(r, "id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) getRobot(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	out, err := a.svc.GetRobot(r.Context(), p.Scope, chi.URLParam(r, "id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) patchRobot(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in RobotPatch
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.UpdateRobot(r.Context(), p.Scope, chi.URLParam(r, "id"), in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) deleteRobot(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	if err := a.svc.DeleteRobot(r.Context(), p.Scope, chi.URLParam(r, "id")); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (a *API) duplicateRobot(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	out, err := a.svc.DuplicateRobot(r.Context(), p.Scope, chi.URLParam(r, "id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, out)
}
