package ops

import (
	"net/http"

	"github.com/go-chi/chi/v5"
)

// registerBoardRoutes registra as rotas de /v1/ops da área: quadro: etapas da empresa, tarefas, etiquetas, data de entrega.
// Papel mínimo por rota: roleguard.go (GET consulta; o resto gestor; /boards/settings só administrador).
// Módulo ligado/desligado: access/routes.go (POST/PATCH/PUT/DELETE em /ops/boards/**).
//
// GET /boards, POST .../move e POST .../comments já estavam registradas em handlers.go com a
// forma antiga; o chi guarda o último registro de cada método+caminho, e este método roda depois,
// então as versões abaixo (com filtros, menções e cartão completo) são as que valem.
func (a *API) registerBoardRoutes(r chi.Router) {
	r.Get("/boards", a.listBoardView)
	r.Post("/boards", a.createBoard)
	r.Patch("/boards/{boardId}", a.updateBoard)
	r.Post("/boards/{boardId}/move", a.moveBoard)
	r.Delete("/boards/{boardId}", a.deleteBoard)

	r.Post("/boards/{boardId}/cards/{cardId}/move", a.moveBoardCard)
	r.Post("/boards/{boardId}/cards/{cardId}/comments", a.addBoardComment)

	r.Post("/boards/stages", a.createStage)
	r.Patch("/boards/stages/{id}", a.updateStage)
	r.Post("/boards/stages/{id}/move", a.moveStage)
	r.Delete("/boards/stages/{id}", a.deleteStage)

	r.Post("/boards/labels", a.createLabel)
	r.Patch("/boards/labels/{id}", a.updateLabel)
	r.Delete("/boards/labels/{id}", a.deleteLabel)

	r.Post("/boards/assets/search", a.searchBoardAssets)
	r.Post("/boards/assets/add", a.addBoardAssetsBatch)
	r.Post("/boards/cards/move-batch", a.moveBoardCardsBatch)
	r.Post("/boards/cards/remove-batch", a.removeBoardCardsBatch)
	r.Post("/boards/{boardId}/cards", a.addBoardCard)
	r.Patch("/boards/{boardId}/cards/{cardId}", a.patchBoardCard)
	r.Delete("/boards/{boardId}/cards/{cardId}", a.deleteBoardCard)
	r.Post("/boards/{boardId}/cards/{cardId}/detail-os", a.detailBoardCardOS)
	r.Post("/boards/{boardId}/cards/{cardId}/tasks", a.addCardTask)
	r.Post("/boards/{boardId}/cards/{cardId}/tasks/{taskId}/toggle", a.toggleCardTask)
	r.Delete("/boards/{boardId}/cards/{cardId}/tasks/{taskId}", a.deleteCardTask)
}

func (a *API) listBoardView(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	f, err := ParseBoardFilter(r.URL.Query())
	if err != nil {
		writeServiceError(w, err)
		return
	}
	v, err := a.svc.ListBoard(r.Context(), p.Scope, f)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"items": v.Boards, "offenders": v.Offenders, "labels": v.Labels, "members": v.Members,
		"deadline_rule": boardRule(),
	})
}

func (a *API) createBoard(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in BoardCreateInput
	if !decodeJSON(w, r, &in) {
		return
	}
	b, err := a.svc.CreateBoard(r.Context(), p.Scope, in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, b)
}

func (a *API) updateBoard(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in BoardPatch
	if !decodeJSON(w, r, &in) {
		return
	}
	b, err := a.svc.UpdateBoard(r.Context(), p.Scope, chi.URLParam(r, "boardId"), in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, b)
}

func (a *API) moveBoard(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in struct {
		Direction string `json:"direction"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	boards, err := a.svc.MoveBoard(r.Context(), p.Scope, chi.URLParam(r, "boardId"), in.Direction)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": boards})
}

func (a *API) deleteBoard(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	if err := a.svc.DeleteBoard(r.Context(), p.Scope, chi.URLParam(r, "boardId")); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (a *API) moveBoardCard(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in struct {
		ColumnID string `json:"column_id"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	card, err := a.svc.MoveBoardCard(r.Context(), p.Scope, chi.URLParam(r, "cardId"), in.ColumnID)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, card)
}

func (a *API) addBoardComment(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in struct {
		Body       string   `json:"body"`
		MentionIDs []string `json:"mention_ids"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	c, err := a.svc.AddBoardComment(r.Context(), p.Scope, chi.URLParam(r, "cardId"), in.Body, in.MentionIDs)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, c)
}

func (a *API) writeStages(w http.ResponseWriter, stages []BoardColumn, err error) {
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"stages": stages})
}

func (a *API) createStage(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in StageCreateInput
	if !decodeJSON(w, r, &in) {
		return
	}
	stages, err := a.svc.CreateStage(r.Context(), p.Scope, in)
	a.writeStages(w, stages, err)
}

func (a *API) updateStage(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in StagePatch
	if !decodeJSON(w, r, &in) {
		return
	}
	stages, err := a.svc.UpdateStage(r.Context(), p.Scope, chi.URLParam(r, "id"), in)
	a.writeStages(w, stages, err)
}

func (a *API) moveStage(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in struct {
		Direction string `json:"direction"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	stages, err := a.svc.MoveStage(r.Context(), p.Scope, chi.URLParam(r, "id"), in.Direction)
	a.writeStages(w, stages, err)
}

func (a *API) deleteStage(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	if err := a.svc.DeleteStage(r.Context(), p.Scope, chi.URLParam(r, "id")); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (a *API) createLabel(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in struct {
		Name  string `json:"name"`
		Color string `json:"color"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	l, err := a.svc.CreateLabel(r.Context(), p.Scope, in.Name, in.Color)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, l)
}

func (a *API) updateLabel(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in struct {
		Name  *string `json:"name"`
		Color *string `json:"color"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	l, err := a.svc.UpdateLabel(r.Context(), p.Scope, chi.URLParam(r, "id"), in.Name, in.Color)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, l)
}

func (a *API) deleteLabel(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	if err := a.svc.DeleteLabel(r.Context(), p.Scope, chi.URLParam(r, "id")); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (a *API) searchBoardAssets(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in struct {
		Q       string `json:"q"`
		BoardID string `json:"board_id"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	items, err := a.svc.SearchBoardAssets(r.Context(), p.Scope, in.Q, in.BoardID)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (a *API) addBoardCard(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in struct {
		VehicleID string `json:"vehicle_id"`
		StageID   string `json:"stage_id"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	c, err := a.svc.AddBoardCard(r.Context(), p.Scope, in.VehicleID, chi.URLParam(r, "boardId"), in.StageID)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, c)
}

func (a *API) deleteBoardCard(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	if err := a.svc.DeleteBoardCard(r.Context(), p.Scope, chi.URLParam(r, "cardId")); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (a *API) detailBoardCardOS(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	c, err := a.svc.DetailBoardCardOS(r.Context(), p.Scope, chi.URLParam(r, "cardId"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, c)
}

func (a *API) addBoardAssetsBatch(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in struct {
		VehicleIDs []string `json:"vehicle_ids"`
		StageID    string   `json:"stage_id"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.AddBoardAssetsBatch(r.Context(), p.Scope, in.VehicleIDs, in.StageID)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) moveBoardCardsBatch(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in struct {
		CardIDs  []string `json:"card_ids"`
		ColumnID string   `json:"column_id"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.MoveBoardCardsBatch(r.Context(), p.Scope, in.CardIDs, in.ColumnID)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) removeBoardCardsBatch(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in struct {
		CardIDs []string `json:"card_ids"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	out, err := a.svc.RemoveBoardCardsBatch(r.Context(), p.Scope, in.CardIDs)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) patchBoardCard(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in CardPatch
	if !decodeJSON(w, r, &in) {
		return
	}
	c, err := a.svc.PatchBoardCard(r.Context(), p.Scope, chi.URLParam(r, "cardId"), in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, c)
}

func (a *API) addCardTask(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in struct {
		Title string `json:"title"`
		DueAt string `json:"due_at"`
	}
	if !decodeJSON(w, r, &in) {
		return
	}
	t, err := a.svc.AddCardTask(r.Context(), p.Scope, chi.URLParam(r, "cardId"), in.Title, in.DueAt)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, t)
}

func (a *API) toggleCardTask(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	t, err := a.svc.ToggleCardTask(r.Context(), p.Scope, chi.URLParam(r, "cardId"), chi.URLParam(r, "taskId"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, t)
}

func (a *API) deleteCardTask(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	if err := a.svc.DeleteCardTask(r.Context(), p.Scope, chi.URLParam(r, "cardId"), chi.URLParam(r, "taskId")); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
