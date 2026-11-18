package catalog_test

// Aceitação do rascunho incompleto: o PATCH aceita só a estrutura mínima, a
// publicação valida o schema inteiro (recusa com a mensagem do campo) e o
// rascunho nunca aparece no que o aplicativo baixa.

import (
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestIncompleteDraftSavesButDoesNotPublish(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	cookie, csrf := loginWeb(t, env, fx.admin.email)

	r := doReq(t, env, http.MethodPost, "/v1/templates",
		map[string]any{"name": "Em construção", "kind": "custom"}, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var tmpl struct {
		ID uuid.UUID `json:"id"`
	}
	require.NoError(t, json.Unmarshal(r.body, &tmpl))
	base := "/v1/templates/" + tmpl.ID.String()
	r = doReq(t, env, http.MethodPost, base+"/versions", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))

	// Incompleto: item sem nome, escolha sem opções, salto para trás e categoria que não existe.
	incomplete := map[string]any{"sections": []any{map[string]any{
		"code": "", "label": "Rascunho secreto", "items": []any{
			map[string]any{"code": "a", "label": "A", "type": "text"},
			map[string]any{"code": "", "label": "", "type": "single_choice", "next_item_code": "a"},
			map[string]any{"code": "c", "label": "C", "type": "ok_nok", "nc_category_code": "NAO_EXISTE"},
		}}}}
	r = doReq(t, env, http.MethodPatch, base+"/versions/1", incomplete, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	// O editor reabre o rascunho incompleto como foi salvo.
	r = doReq(t, env, http.MethodGet, base+"/versions", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.Contains(t, string(r.body), "Rascunho secreto")

	// Estrutura inválida continua sendo recusada no rascunho (código repetido).
	dup := map[string]any{"sections": []any{map[string]any{
		"code": "s", "label": "S", "items": []any{
			map[string]any{"code": "a", "label": "A", "type": "text"},
			map[string]any{"code": "a", "label": "B", "type": "text"},
		}}}}
	r = doReq(t, env, http.MethodPatch, base+"/versions/1", dup, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
	require.Contains(t, string(r.body), "sections[0].items[1].code")
	require.Contains(t, string(r.body), "código de item duplicado")

	// Publicar o incompleto é recusado, com a mensagem do campo que falta.
	r = doReq(t, env, http.MethodPatch, base+"/versions/1", incomplete, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, base+"/versions/1/publish", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusBadRequest, r.status, string(r.body))
	require.Contains(t, string(r.body), "sections[0].code")
	require.Contains(t, string(r.body), "código obrigatório")
	require.Contains(t, string(r.body), "sections[0].items[1].label")
	require.Contains(t, string(r.body), "rótulo obrigatório")
	require.Contains(t, string(r.body), "sections[0].items[1].options")
	require.Contains(t, string(r.body), "ao menos uma opção é obrigatória")
	require.Contains(t, string(r.body), "o salto só pode ir para um item posterior")
	require.Contains(t, string(r.body), "categoria de NC inexistente")

	// Nada foi publicado: current_version segue 0 e o aplicativo não recebe o rascunho.
	var current int
	require.NoError(t, env.admin.QueryRow(t.Context(),
		`select current_version from checklist_templates where id = $1`, tmpl.ID).Scan(&current))
	require.Equal(t, 0, current)
	r = doReq(t, env, http.MethodGet, "/v1/sync/reference", nil, map[string]string{"Cookie": "kx_session=" + cookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NotContains(t, string(r.body), "Rascunho secreto")

	// Completo: o mesmo rascunho passa a publicar normalmente.
	complete := map[string]any{"sections": []any{map[string]any{
		"code": "s", "label": "Seção", "items": []any{
			map[string]any{"code": "a", "label": "A", "type": "text"},
			map[string]any{"code": "b", "label": "B", "type": "single_choice",
				"options": []any{
					map[string]any{"code": "sim", "label": "Sim"},
					map[string]any{"code": "nao", "label": "Não", "attention": true}}},
		}}}}
	r = doReq(t, env, http.MethodPatch, base+"/versions/1", complete, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, base+"/versions/1/publish", nil, webHdrs(cookie, csrf))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.NoError(t, env.admin.QueryRow(t.Context(),
		`select current_version from checklist_templates where id = $1`, tmpl.ID).Scan(&current))
	require.Equal(t, 1, current, fmt.Sprintf("template %s deveria estar na versão 1", tmpl.ID))
}
