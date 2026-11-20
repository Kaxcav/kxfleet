package catalog_test

// DEF-VEI-003 — Conflitos 409 de veículos devolvem Problem com detail em
// português explicando o motivo (placa repetida na empresa, troca de situação
// não permitida, bloqueio/liberação fora de situação compatível).

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/catalog"
)

type problemBody struct {
	Type   string `json:"type"`
	Title  string `json:"title"`
	Status int    `json:"status"`
	Detail string `json:"detail"`
}

func decodeProblem409(t *testing.T, r httpResp) problemBody {
	t.Helper()
	require.Equal(t, http.StatusConflict, r.status, string(r.body))
	var prob problemBody
	require.NoError(t, json.Unmarshal(r.body, &prob))
	require.Equal(t, "urn:kxfleet:conflict", prob.Type)
	require.Equal(t, http.StatusConflict, prob.Status)
	return prob
}

func TestConflictErrorIsErrConflict(t *testing.T) {
	byValue := catalog.ConflictError{Detail: "Já existe um ativo com a placa ABC1D23 nesta empresa."}
	wrapped := fmt.Errorf("contexto: %w", byValue)

	require.ErrorIs(t, byValue, catalog.ErrConflict)
	require.ErrorIs(t, wrapped, catalog.ErrConflict)
	var got catalog.ConflictError
	require.ErrorAs(t, wrapped, &got)
	require.Equal(t, byValue.Detail, got.Detail)
	require.True(t, errors.Is(catalog.ConflictError{}, catalog.ErrConflict))
}

func TestVehicleConflictDetail(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	cookie, csrf := loginWeb(t, env, fx.admin.email)
	hdrs := webHdrs(cookie, csrf)

	// 1. Criar ativo e repetir a mesma placa na mesma empresa → 409 com o motivo da placa.
	v1ID := createVehicleViaAPI(t, env, cookie, csrf, "ABC1D23", fx.unitA)

	r := doReq(t, env, http.MethodPost, "/v1/vehicles",
		map[string]any{"plate": "abc1d23", "kind": "van", "unit_id": fx.unitA.String()},
		hdrs)
	prob := decodeProblem409(t, r)
	require.Equal(t, "Já existe um ativo com a placa ABC1D23 nesta empresa.", prob.Detail)

	// 2. Editar outro ativo trocando para placa já existente → 409 com o mesmo motivo.
	v2ID := createVehicleViaAPI(t, env, cookie, csrf, "XYZ9K88", fx.unitA)

	r = doReq(t, env, http.MethodPatch, "/v1/vehicles/"+v2ID,
		map[string]any{"plate": "abc1d23"},
		hdrs)
	prob = decodeProblem409(t, r)
	require.Equal(t, "Já existe um ativo com a placa ABC1D23 nesta empresa.", prob.Detail)

	// 3. Troca de situação não permitida no PATCH (tentar bloquear direto ou sair de bloqueado).
	r = doReq(t, env, http.MethodPatch, "/v1/vehicles/"+v2ID,
		map[string]any{"status": "blocked"},
		hdrs)
	prob = decodeProblem409(t, r)
	require.Equal(t, "Para bloquear este ativo, use a ação Bloquear na página do ativo.", prob.Detail)

	r = doReq(t, env, http.MethodPost, "/v1/vehicles/"+v2ID+"/block",
		map[string]any{"reason": "teste"},
		hdrs)
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	r = doReq(t, env, http.MethodPatch, "/v1/vehicles/"+v2ID,
		map[string]any{"status": "active"},
		hdrs)
	prob = decodeProblem409(t, r)
	require.Equal(t, "Este ativo está bloqueado. Use a ação Liberar na página do ativo antes de mudar a situação.", prob.Detail)

	// 4. Bloquear ou liberar ativo em manutenção → 409 com a situação atual explicada.
	r = doReq(t, env, http.MethodPatch, "/v1/vehicles/"+v1ID,
		map[string]any{"status": "maintenance"},
		hdrs)
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	r = doReq(t, env, http.MethodPost, "/v1/vehicles/"+v1ID+"/block", nil, hdrs)
	prob = decodeProblem409(t, r)
	require.Equal(t, "Só ativos em uso podem ser bloqueados. A situação atual deste ativo é Em manutenção.", prob.Detail)

	r = doReq(t, env, http.MethodPost, "/v1/vehicles/"+v1ID+"/unblock", nil, hdrs)
	prob = decodeProblem409(t, r)
	require.Equal(t, "Só ativos bloqueados podem ser liberados. A situação atual deste ativo é Em manutenção.", prob.Detail)
}
