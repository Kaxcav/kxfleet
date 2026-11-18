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

	// salto de "b" para trás ("a") → 400 no campo certo
	r = doReq(t, env, http.MethodPatch, patch, build("a"), webHdrs(cookie, csrf))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
	require.Contains(t, string(r.body), "sections[0].items[1].next_item_code")

	// salto da opção para trás também é recusado
	bad := build("c")
	bad["sections"].([]any)[0].(map[string]any)["items"].([]any)[2].(map[string]any)["type"] = "single_choice"
	bad["sections"].([]any)[0].(map[string]any)["items"].([]any)[2].(map[string]any)["options"] = []any{
		map[string]any{"code": "z", "label": "Z", "next_item_code": "a"}}
	r = doReq(t, env, http.MethodPatch, patch, bad, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
	require.Contains(t, string(r.body), "sections[0].items[2].options[0].next_item_code")

	// schema válido (salto para frente, opções, apontamentos) → 200 e publica
	r = doReq(t, env, http.MethodPatch, patch, build("$end"), webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, patch+"/publish", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
}
