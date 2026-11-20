package metrics_test

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

type todayAttentionItemResp struct {
	Vehicle struct {
		ID string `json:"id"`
	} `json:"vehicle"`
	OpenNCChecklistID *string `json:"open_nc_checklist_id"`
}

func submitChecklistAt(t *testing.T, env *testEnv, fx fixture, vehicleID uuid.UUID, completedAt time.Time, items []map[string]any) string {
	t.Helper()
	var devID uuid.UUID
	require.NoError(t, env.admin.QueryRow(context.Background(),
		`select id from devices where user_id = $1 order by created_at desc limit 1`, fx.inspector.id).Scan(&devID))
	cl := mkChecklist(t, fx, vehicleID, completedAt, items)
	r := doReq(t, env, http.MethodPost, "/v1/sync/batches", map[string]any{
		"client_batch_id": uuid.Must(uuid.NewV7()).String(),
		"device_id":       devID.String(),
		"checklists":      []any{cl},
	}, bearerHdrs(fx.inspToken))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var out struct {
		Accepted []struct {
			ID string `json:"id"`
		} `json:"accepted"`
	}
	require.NoError(t, json.Unmarshal(r.body, &out))
	require.Len(t, out.Accepted, 1, string(r.body))
	return out.Accepted[0].ID
}

func getTodayAttention(t *testing.T, env *testEnv, path, cookie string) (map[string]todayAttentionItemResp, map[string]map[string]any) {
	t.Helper()
	r := doReq(t, env, http.MethodGet, path, nil, map[string]string{"Cookie": "kx_session=" + cookie})
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	var parsed struct {
		Attention []todayAttentionItemResp `json:"attention"`
	}
	require.NoError(t, json.Unmarshal(r.body, &parsed))
	byVehicle := make(map[string]todayAttentionItemResp, len(parsed.Attention))
	for _, item := range parsed.Attention {
		byVehicle[item.Vehicle.ID] = item
	}

	var raw struct {
		Attention []map[string]any `json:"attention"`
	}
	require.NoError(t, json.Unmarshal(r.body, &raw))
	rawByVehicle := make(map[string]map[string]any, len(raw.Attention))
	for _, item := range raw.Attention {
		veh, _ := item["vehicle"].(map[string]any)
		if id, _ := veh["id"].(string); id != "" {
			rawByVehicle[id] = item
		}
	}
	return byVehicle, rawByVehicle
}

// TestTodayOpenNCChecklistID garante que cada item de atenção em GET /v1/today traz
// open_nc_checklist_id apontando para o checklist mais recente do ativo com NC aberta
// (open ou in_progress), omite o campo quando não há NC aberta e respeita o escopo de filial.
func TestTodayOpenNCChecklistID(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()

	adminCookie, adminCSRF := loginWeb(t, env, fx.admin.email)
	mgrCookie, mgrCSRF := loginWeb(t, env, fx.manager.email)

	// Segundo veículo bloqueado sem nenhum checklist com NC aberta.
	vehicleBID := uuid.MustParse(createVehicleViaAPI(t, env, adminCookie, adminCSRF, "DEF2G34", fx.unitA))
	r := doReq(t, env, http.MethodPost, "/v1/vehicles/"+vehicleBID.String()+"/block",
		map[string]any{"reason": "Manutenção preventiva"}, webHdrs(mgrCookie, mgrCSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))

	// Checklist de 5 dias atrás com NCs crítica + alta → ativo entra em attention.
	now := time.Now().UTC()
	oldChecklistID := submitChecklistAt(t, env, fx, fx.vehicleAID, now.Add(-5*24*time.Hour), nokItems("freio_servico", "pneus"))
	drain(t, env)

	items, rawItems := getTodayAttention(t, env, "/v1/today", mgrCookie)
	require.Contains(t, items, fx.vehicleAID.String())
	require.NotNil(t, items[fx.vehicleAID.String()].OpenNCChecklistID)
	require.Equal(t, oldChecklistID, *items[fx.vehicleAID.String()].OpenNCChecklistID)

	require.Contains(t, items, vehicleBID.String())
	require.Nil(t, items[vehicleBID.String()].OpenNCChecklistID)
	_, hasKey := rawItems[vehicleBID.String()]["open_nc_checklist_id"]
	require.False(t, hasKey, "ativo sem NC aberta não deve enviar open_nc_checklist_id")

	// Checklist de 2 dias atrás com nova NC aberta + checklist aprovado hoje sem NC:
	// o campo deve apontar para o checklist de 2 dias atrás (mais recente COM NC aberta).
	newerNCChecklistID := submitChecklistAt(t, env, fx, fx.vehicleAID, now.Add(-2*24*time.Hour), nokItems("luzes"))
	_ = submitChecklistAt(t, env, fx, fx.vehicleAID, now.Add(-1*time.Hour), okItems())
	r = doReq(t, env, http.MethodPost, "/v1/vehicles/"+fx.vehicleAID.String()+"/block",
		map[string]any{"reason": "Aguardando revisão"}, webHdrs(mgrCookie, mgrCSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	drain(t, env)

	items, _ = getTodayAttention(t, env, "/v1/today", mgrCookie)
	require.NotNil(t, items[fx.vehicleAID.String()].OpenNCChecklistID)
	require.Equal(t, newerNCChecklistID, *items[fx.vehicleAID.String()].OpenNCChecklistID)

	// NC em andamento (in_progress, com O.S. criada) continua contando como aberta.
	var newerNCID string
	require.NoError(t, env.admin.QueryRow(ctx,
		`select id::text from nonconformities where checklist_id = $1 limit 1`,
		uuid.MustParse(newerNCChecklistID)).Scan(&newerNCID))
	r = doReq(t, env, http.MethodPost, "/v1/nonconformities/"+newerNCID+"/work-order",
		map[string]any{"title": "Trocar lâmpada"}, webHdrs(mgrCookie, mgrCSRF))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	drain(t, env)

	items, _ = getTodayAttention(t, env, "/v1/today", mgrCookie)
	require.NotNil(t, items[fx.vehicleAID.String()].OpenNCChecklistID)
	require.Equal(t, newerNCChecklistID, *items[fx.vehicleAID.String()].OpenNCChecklistID)

	// Resolvendo a NC de 2 dias atrás, o mais recente com NC aberta volta a ser o de 5 dias atrás.
	r = doReq(t, env, http.MethodPatch, "/v1/nonconformities/"+newerNCID,
		map[string]any{"status": "resolved", "note": "Consertado"}, webHdrs(mgrCookie, mgrCSRF))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	drain(t, env)

	items, _ = getTodayAttention(t, env, "/v1/today", mgrCookie)
	require.NotNil(t, items[fx.vehicleAID.String()].OpenNCChecklistID)
	require.Equal(t, oldChecklistID, *items[fx.vehicleAID.String()].OpenNCChecklistID)

	// Resolvendo também as NCs antigas (ativo segue bloqueado em attention), o campo some.
	rows, err := env.admin.Query(ctx,
		`select id::text from nonconformities where vehicle_id = $1 and status in ('open', 'in_progress')`,
		fx.vehicleAID)
	require.NoError(t, err)
	var remainingNCs []string
	for rows.Next() {
		var id string
		require.NoError(t, rows.Scan(&id))
		remainingNCs = append(remainingNCs, id)
	}
	rows.Close()
	require.NoError(t, rows.Err())
	for _, ncID := range remainingNCs {
		r = doReq(t, env, http.MethodPatch, "/v1/nonconformities/"+ncID,
			map[string]any{"status": "resolved", "note": "Revisado"}, webHdrs(mgrCookie, mgrCSRF))
		require.Equal(t, http.StatusOK, r.status, string(r.body))
	}
	drain(t, env)

	items, rawItems = getTodayAttention(t, env, "/v1/today", mgrCookie)
	require.Contains(t, items, fx.vehicleAID.String())
	require.Nil(t, items[fx.vehicleAID.String()].OpenNCChecklistID)
	_, hasKey = rawItems[fx.vehicleAID.String()]["open_nc_checklist_id"]
	require.False(t, hasKey)

	// Isolamento por filial: outra unidade do mesmo tenant não enxerga o ativo da unidade A.
	var unitB uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-02', 'Unidade 2') returning id`,
		fx.tenantA).Scan(&unitB))
	itemsUnitB, _ := getTodayAttention(t, env, "/v1/today?unit="+unitB.String(), mgrCookie)
	require.Empty(t, itemsUnitB)
}
