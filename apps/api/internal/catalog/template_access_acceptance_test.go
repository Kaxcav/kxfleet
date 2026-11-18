package catalog_test

// Aceite da onda 4 (A): acesso a formulários por usuário, GET /templates/{id}
// e o filtro/delta de /sync/reference.

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func insertTemplate(t *testing.T, env *testEnv, tenant uuid.UUID, name string) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`insert into checklist_templates (tenant_id, name, kind) values ($1, $2, 'pre_trip') returning id`,
		tenant, name).Scan(&id))
	return id
}

type refTemplates struct {
	Cursor    string `json:"cursor"`
	Templates []struct {
		Template struct {
			ID     uuid.UUID `json:"id"`
			Status string    `json:"status"`
		} `json:"template"`
	} `json:"templates"`
}

func (r refTemplates) status() map[uuid.UUID]string {
	m := map[uuid.UUID]string{}
	for _, t := range r.Templates {
		m[t.Template.ID] = t.Template.Status
	}
	return m
}

func syncRef(t *testing.T, env *testEnv, cookie, since string) refTemplates {
	t.Helper()
	path := "/v1/sync/reference"
	if since != "" {
		path += "?since=" + url.QueryEscape(since)
	}
	r := doReq(t, env, http.MethodGet, path, nil, map[string]string{"Cookie": "kx_session=" + cookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var out refTemplates
	require.NoError(t, json.Unmarshal(r.body, &out))
	return out
}

func accessPath(u uuid.UUID) string { return "/v1/users/" + u.String() + "/template-access" }

type accessBody struct {
	Mode        string      `json:"mode"`
	TemplateIDs []uuid.UUID `json:"template_ids"`
}

func TestUserTemplateAccess(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	adminC, adminCSRF := loginWeb(t, env, fx.admin.email)
	inspC, inspCSRF := loginWeb(t, env, fx.inspector.email)
	outC, outCSRF := loginWeb(t, env, fx.outsider.email)
	tA := insertTemplate(t, env, fx.tenantA, "A")
	tB := insertTemplate(t, env, fx.tenantA, "B")
	tC := insertTemplate(t, env, fx.tenantA, "C")
	tOther := insertTemplate(t, env, fx.tenantB, "Outro tenant")

	// padrão sem registro: GET devolve all_templates e a referência traz tudo
	r := doReq(t, env, http.MethodGet, accessPath(fx.inspector.id), nil, webHdrs(inspC, inspCSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var got accessBody
	require.NoError(t, json.Unmarshal(r.body, &got))
	require.Equal(t, "all_templates", got.Mode)
	require.NotNil(t, got.TemplateIDs)
	require.Empty(t, got.TemplateIDs)
	c0 := syncRef(t, env, inspC, "")
	require.Len(t, c0.Templates, 3)

	// PUT: não admin → 403 (inclusive no próprio acesso); admin ok
	r = doReq(t, env, http.MethodPut, accessPath(fx.inspector.id),
		map[string]any{"mode": "no_templates"}, webHdrs(inspC, inspCSRF))
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))
	// GET do acesso de outro usuário por não admin → 403
	r = doReq(t, env, http.MethodGet, accessPath(fx.admin.id), nil, webHdrs(inspC, inspCSRF))
	require.Equal(t, http.StatusForbidden, r.status, string(r.body))

	// validações: mode inválido e template de outro tenant → 400
	r = doReq(t, env, http.MethodPut, accessPath(fx.inspector.id),
		map[string]any{"mode": "tudo"}, webHdrs(adminC, adminCSRF))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
	require.Contains(t, string(r.body), "mode")
	r = doReq(t, env, http.MethodPut, accessPath(fx.inspector.id),
		map[string]any{"mode": "selected_templates", "template_ids": []string{tA.String(), tOther.String()}}, webHdrs(adminC, adminCSRF))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
	require.Contains(t, string(r.body), "template_ids")

	// usuário/admin de outro tenant → 404 (sem vazar existência)
	r = doReq(t, env, http.MethodGet, accessPath(fx.inspector.id), nil, webHdrs(outC, outCSRF))
	require.Equal(t, http.StatusNotFound, r.status, string(r.body))
	r = doReq(t, env, http.MethodPut, accessPath(fx.inspector.id),
		map[string]any{"mode": "no_templates"}, webHdrs(outC, outCSRF))
	require.Equal(t, http.StatusNotFound, r.status, string(r.body))
	r = doReq(t, env, http.MethodPut, accessPath(fx.outsider.id),
		map[string]any{"mode": "no_templates"}, webHdrs(adminC, adminCSRF))
	require.Equal(t, http.StatusNotFound, r.status, string(r.body))
	r = doReq(t, env, http.MethodGet, accessPath(uuid.New()), nil, webHdrs(adminC, adminCSRF))
	require.Equal(t, http.StatusNotFound, r.status, string(r.body))

	// PUT selected [A] (com repetido) por admin; o próprio usuário lê
	r = doReq(t, env, http.MethodPut, accessPath(fx.inspector.id),
		map[string]any{"mode": "selected_templates", "template_ids": []string{tA.String(), tA.String()}}, webHdrs(adminC, adminCSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodGet, accessPath(fx.inspector.id), nil, webHdrs(inspC, inspCSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	got = accessBody{}
	require.NoError(t, json.Unmarshal(r.body, &got))
	require.Equal(t, "selected_templates", got.Mode)
	require.Equal(t, []uuid.UUID{tA}, got.TemplateIDs)

	var audits int
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`select count(*) from audit_log where action = 'catalog.user_template_access' and target_id = $1`,
		fx.inspector.id).Scan(&audits))
	require.Equal(t, 1, audits)

	// delta com cursor ANTIGO (c0, anterior ao PUT): o inspetor recebe a lista
	// nova — tA completo e tB/tC sinalizados como archived — e o cursor avança
	d1 := syncRef(t, env, inspC, c0.Cursor)
	require.Equal(t, map[uuid.UUID]string{tA: "active", tB: "archived", tC: "archived"}, d1.status())
	cur0, err := time.Parse(time.RFC3339Nano, c0.Cursor)
	require.NoError(t, err)
	cur1, err := time.Parse(time.RFC3339Nano, d1.Cursor)
	require.NoError(t, err)
	require.True(t, cur1.After(cur0), "cursor deve passar do updated_at do acesso")
	// sincronização seguinte volta ao delta normal (nada mudou)
	require.Empty(t, syncRef(t, env, inspC, d1.Cursor).Templates)
	// carga inicial: só o selecionado
	require.Equal(t, map[uuid.UUID]string{tA: "active"}, syncRef(t, env, inspC, "").status())

	// admin e manager não são filtrados
	require.Len(t, syncRef(t, env, adminC, "").Templates, 3)
	mgrC, _ := loginWeb(t, env, fx.manager.email)
	require.Len(t, syncRef(t, env, mgrC, "").Templates, 3)

	// amplia o acesso: tB entra (sem ter mudado desde o cursor do app) e vem ativo
	r = doReq(t, env, http.MethodPut, accessPath(fx.inspector.id),
		map[string]any{"mode": "selected_templates", "template_ids": []string{tA.String(), tB.String()}}, webHdrs(adminC, adminCSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	d2 := syncRef(t, env, inspC, d1.Cursor)
	require.Equal(t, map[uuid.UUID]string{tA: "active", tB: "active", tC: "archived"}, d2.status())

	// no_templates: carga inicial vazia; delta arquiva tudo; template_ids gravado vazio
	r = doReq(t, env, http.MethodPut, accessPath(fx.inspector.id),
		map[string]any{"mode": "no_templates", "template_ids": []string{tA.String()}}, webHdrs(adminC, adminCSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	got = accessBody{}
	require.NoError(t, json.Unmarshal(r.body, &got))
	require.Empty(t, got.TemplateIDs)
	require.Empty(t, syncRef(t, env, inspC, "").Templates)
	d3 := syncRef(t, env, inspC, d2.Cursor)
	require.Equal(t, map[uuid.UUID]string{tA: "archived", tB: "archived", tC: "archived"}, d3.status())

	// volta ao padrão: tudo reaparece ativo
	r = doReq(t, env, http.MethodPut, accessPath(fx.inspector.id),
		map[string]any{"mode": "all_templates"}, webHdrs(adminC, adminCSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	d4 := syncRef(t, env, inspC, d3.Cursor)
	require.Equal(t, map[uuid.UUID]string{tA: "active", tB: "active", tC: "active"}, d4.status())
}

func TestGetTemplateByID(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	adminC, adminCSRF := loginWeb(t, env, fx.admin.email)
	viewerC, viewerCSRF := loginWeb(t, env, fx.viewer.email)
	outC, outCSRF := loginWeb(t, env, fx.outsider.email)
	tA := insertTemplate(t, env, fx.tenantA, "Pré-viagem")

	path := fmt.Sprintf("/v1/templates/%s", tA)
	r := doReq(t, env, http.MethodGet, path, nil, webHdrs(adminC, adminCSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var tmpl struct {
		ID   uuid.UUID `json:"id"`
		Name string    `json:"name"`
	}
	require.NoError(t, json.Unmarshal(r.body, &tmpl))
	require.Equal(t, tA, tmpl.ID)
	require.Equal(t, "Pré-viagem", tmpl.Name)

	r = doReq(t, env, http.MethodGet, path, nil, webHdrs(viewerC, viewerCSRF))
	require.Equal(t, http.StatusOK, r.status, "qualquer papel do tenant lê")
	r = doReq(t, env, http.MethodGet, path, nil, webHdrs(outC, outCSRF))
	require.Equal(t, http.StatusNotFound, r.status, string(r.body))
	r = doReq(t, env, http.MethodGet, fmt.Sprintf("/v1/templates/%s", uuid.New()), nil, webHdrs(adminC, adminCSRF))
	require.Equal(t, http.StatusNotFound, r.status, string(r.body))
	r = doReq(t, env, http.MethodGet, path, nil, nil)
	require.Equal(t, http.StatusUnauthorized, r.status, string(r.body))
}
