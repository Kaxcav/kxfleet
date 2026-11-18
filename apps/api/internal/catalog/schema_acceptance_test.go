package catalog_test

// Aceitação da validação de schema da SPEC de paridade (§4) pela API real:
// PATCH recusa salto para trás com erro no campo certo; schema válido com
// opções, apontamentos e salto para frente publica.

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestTemplateSchemaJumpsAndNewTypes(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	cookie, csrf := loginWeb(t, env, fx.admin.email)

	r := doReq(t, env, http.MethodPost, "/v1/templates",
		map[string]any{"name": "Paridade", "kind": "pre_trip"}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var tmpl struct {
		ID uuid.UUID `json:"id"`
	}
	require.NoError(t, json.Unmarshal(r.body, &tmpl))
	r = doReq(t, env, http.MethodPost, "/v1/templates/"+tmpl.ID.String()+"/versions", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	patch := fmt.Sprintf("/v1/templates/%s/versions/1", tmpl.ID)

	build := func(jumpFromSecond string) map[string]any {
		return map[string]any{"sections": []any{map[string]any{
			"code": "s", "label": "S", "items": []any{
				map[string]any{"code": "a", "label": "A", "type": "single_choice",
					"options": []any{
						map[string]any{"code": "x", "label": "X", "next_item_code": "c"},
						map[string]any{"code": "y", "label": "Y", "attention": true},
					}},
				map[string]any{"code": "b", "label": "B", "type": "os_appointment",
					"next_item_code": jumpFromSecond,
					"config": map[string]any{"appointments": []any{
						map[string]any{"code": "p1", "label": "P1", "critical": true}}}},
				map[string]any{"code": "c", "label": "C", "type": "text"},
			}}}}
	}

	// salto de "b" para trás ("a"): o rascunho salva e publicar recusa no campo certo
	r = doReq(t, env, http.MethodPatch, patch, build("a"), webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, patch+"/publish", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
	require.Contains(t, string(r.body), "sections[0].items[1].next_item_code")

	// salto da opção para trás também é recusado ao publicar
	bad := build("c")
	bad["sections"].([]any)[0].(map[string]any)["items"].([]any)[2].(map[string]any)["type"] = "single_choice"
	bad["sections"].([]any)[0].(map[string]any)["items"].([]any)[2].(map[string]any)["options"] = []any{
		map[string]any{"code": "z", "label": "Z", "next_item_code": "a"}}
	r = doReq(t, env, http.MethodPatch, patch, bad, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, patch+"/publish", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
	require.Contains(t, string(r.body), "sections[0].items[2].options[0].next_item_code")

	// schema válido (salto para frente, opções, apontamentos) → 200 e publica
	r = doReq(t, env, http.MethodPatch, patch, build("$end"), webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, patch+"/publish", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
}

// TestListTemplateVersions — GET /templates/{id}/versions (onda 3 §G): template
// com publicada + rascunho devolve as duas, mais nova primeiro, com schema;
// outro tenant → 404; papel não admin lê; sem autenticação → 401.
func TestListTemplateVersions(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	cookie, csrf := loginWeb(t, env, fx.admin.email)

	r := doReq(t, env, http.MethodPost, "/v1/templates",
		map[string]any{"name": "Versões", "kind": "pre_trip"}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var tmpl struct {
		ID uuid.UUID `json:"id"`
	}
	require.NoError(t, json.Unmarshal(r.body, &tmpl))
	base := "/v1/templates/" + tmpl.ID.String()

	r = doReq(t, env, http.MethodPost, base+"/versions", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	schema := map[string]any{
		"settings": map[string]any{"presentation": "one_per_screen", "require_final_signature": false},
		"sections": []any{map[string]any{"code": "s", "label": "S", "items": []any{
			map[string]any{"code": "a", "label": "A", "type": "photo",
				"config": map[string]any{"media_limit": 2, "media_min": 2}}}}}}
	r = doReq(t, env, http.MethodPatch, base+"/versions/1", schema, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, base+"/versions/1/publish", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, base+"/versions", nil, webHdrs(cookie, csrf)) // v2 rascunho
	require.Equal(t, http.StatusCreated, r.status, string(r.body))

	type verList struct {
		Items []struct {
			Version int             `json:"version"`
			Status  string          `json:"status"`
			Schema  json.RawMessage `json:"schema"`
		} `json:"items"`
	}
	check := func(r httpResp) {
		require.Equal(t, http.StatusOK, r.status, string(r.body))
		var l verList
		require.NoError(t, json.Unmarshal(r.body, &l))
		require.Len(t, l.Items, 2)
		require.Equal(t, 2, l.Items[0].Version)
		require.Equal(t, "draft", l.Items[0].Status)
		require.Equal(t, 1, l.Items[1].Version)
		require.Equal(t, "published", l.Items[1].Status)
		require.Contains(t, string(l.Items[1].Schema), "one_per_screen")
		require.Contains(t, string(l.Items[1].Schema), "media_min")
	}
	check(doReq(t, env, http.MethodGet, base+"/versions", nil, webHdrs(cookie, csrf)))

	// papel não admin autenticado consegue ler
	vCookie, vCsrf := loginWeb(t, env, fx.viewer.email)
	check(doReq(t, env, http.MethodGet, base+"/versions", nil, webHdrs(vCookie, vCsrf)))

	// template de outro tenant → 404
	oCookie, oCsrf := loginWeb(t, env, fx.outsider.email)
	r = doReq(t, env, http.MethodGet, base+"/versions", nil, webHdrs(oCookie, oCsrf))
	require.Equal(t, http.StatusNotFound, r.status, string(r.body))

	// sem autenticação → 401
	r = doReq(t, env, http.MethodGet, base+"/versions", nil, nil)
	require.Equal(t, http.StatusUnauthorized, r.status, string(r.body))

	// schema com presentation inválida é recusado no PATCH
	bad := map[string]any{"settings": map[string]any{"presentation": "carrossel"},
		"sections": schema["sections"]}
	r = doReq(t, env, http.MethodPatch, base+"/versions/2", bad, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
	require.Contains(t, string(r.body), "settings.presentation")
}
