package access_test

// Onda "O.S. de verdade" no servidor completo (mux de produção, Postgres 17 + Redis 7):
//   - "Criar O.S." pela não conformidade aparece em GET /ops/service-orders e no quadro, a rota
//     antiga mantém o formato e os eventos work_order.* continuam saindo;
//   - as rotas novas respeitam o portão da Central de controle (módulo desligado → 403);
//   - outra empresa não lê nem altera O.S., apontamento ou configuração do quadro.

import (
	"context"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/access"
)

func TestOSDeVerdadeCompleteStack(t *testing.T) {
	ctx := context.Background()
	e := newEnv(t)

	var partnerID, tenantA, tenantB, unitA, vehicleA, ncID uuid.UUID
	require.NoError(t, e.admin.QueryRow(ctx, `insert into partners (slug, name) values ('p-osv','Parceiro') returning id`).Scan(&partnerID))
	require.NoError(t, e.admin.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1,'osv-a','OSV A') returning id`, partnerID).Scan(&tenantA))
	require.NoError(t, e.admin.QueryRow(ctx, `insert into tenants (partner_id, slug, name) values ($1,'osv-b','OSV B') returning id`, partnerID).Scan(&tenantB))
	require.NoError(t, e.admin.QueryRow(ctx, `insert into units (tenant_id, code, name) values ($1,'U1','Unidade 1') returning id`, tenantA).Scan(&unitA))
	require.NoError(t, e.admin.QueryRow(ctx, `insert into vehicles (tenant_id, unit_id, plate, kind) values ($1,$2,'OSV1A23','truck') returning id`, tenantA, unitA).Scan(&vehicleA))
	require.NoError(t, e.admin.QueryRow(ctx,
		`insert into nonconformities (tenant_id, unit_id, checklist_id, completed_at, vehicle_id, item_code, severity, status)
		 values ($1, $2, $3, now(), $4, 'freio_vazamento', 'high', 'open') returning id`,
		tenantA, unitA, uuid.New(), vehicleA).Scan(&ncID))
	e.createUser(t, "admin@osv-a.test", "Admin A", tenantA, "tenant_admin")
	e.createUser(t, "admin@osv-b.test", "Admin B", tenantB, "tenant_admin")
	adm := e.login(t, "admin@osv-a.test")
	admB := e.login(t, "admin@osv-b.test")

	// --- teste 1: "Criar O.S." pela não conformidade ---------------------------------
	r := adm.call(t, http.MethodPost, "/v1/nonconformities/"+ncID.String()+"/work-order",
		map[string]any{"title": "Trocar flexível do freio", "note": "urgente"})
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	wo := r.json(t)
	woID := wo["id"].(string)
	// a rota do contrato mantém exatamente o formato de resposta
	for _, k := range []string{"id", "tenant_id", "unit_id", "vehicle_id", "source_nc_id", "status", "title", "note", "created_by", "created_at"} {
		require.Contains(t, wo, k, "campo %s da WorkOrder", k)
	}
	require.Len(t, wo, 10, "nenhum campo a mais (done_at só aparece quando concluída, como antes)")
	require.Equal(t, "open", wo["status"])
	require.Equal(t, ncID.String(), wo["source_nc_id"])
	require.Equal(t, "Trocar flexível do freio", wo["title"])
	require.Equal(t, "urgente", wo["note"])
	require.NotContains(t, wo, "done_at")

	var created int
	require.NoError(t, e.admin.QueryRow(ctx, `select count(*) from events where type = 'work_order.created' and aggregate_id = $1`, woID).Scan(&created))
	require.Equal(t, 1, created, "o evento work_order.created continua saindo")

	// a O.S. aparece em Serviços com o mesmo id
	r = adm.call(t, http.MethodGet, "/v1/ops/service-orders", nil)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var found map[string]any
	for _, it := range r.json(t)["items"].([]any) {
		if m := it.(map[string]any); m["id"] == woID {
			found = m
		}
	}
	require.NotNil(t, found, "a O.S. criada pela NC aparece em GET /ops/service-orders")
	require.Equal(t, "open", found["step"])
	require.Equal(t, "internal", found["origin"])
	require.Equal(t, ncID.String(), found["nc_id"])
	require.Equal(t, "OSV1A23", found["vehicle_plate"])
	// a não conformidade virou o primeiro apontamento da O.S. (a O.S. não nasce vazia)
	require.EqualValues(t, 1, found["appointments_total"], "apontamento criado a partir da NC")
	det := adm.call(t, http.MethodGet, "/v1/ops/service-orders/"+woID, nil)
	require.Equal(t, http.StatusOK, det.status, string(det.body))
	firstAp := det.json(t)["appointments"].([]any)[0].(map[string]any)
	require.Equal(t, "Freio vazamento", firstAp["name"])
	require.Equal(t, ncID.String(), firstAp["nc_id"])

	// e no quadro (a NC deixa de ser cartão solto)
	r = adm.call(t, http.MethodGet, "/v1/ops/boards", nil)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var card map[string]any
	nc := 0
	for _, c := range r.json(t)["items"].([]any)[0].(map[string]any)["cards"].([]any) {
		m := c.(map[string]any)
		if m["id"] == "os:"+woID {
			card = m
		}
		if m["id"] == "nc:"+ncID.String() {
			nc++
		}
	}
	require.NotNil(t, card, "a O.S. criada pela NC aparece no quadro")
	openStage := ""
	for _, col := range r.json(t)["items"].([]any)[0].(map[string]any)["columns"].([]any) {
		if m := col.(map[string]any); openStage == "" && m["step"] == "open" {
			openStage = m["id"].(string)
		}
	}
	require.NotEmpty(t, openStage)
	require.Equal(t, openStage, card["column_id"], "a O.S. nova entra na primeira etapa de abertura")
	require.Equal(t, 0, nc)

	// a mesma NC não abre outra O.S. (409), nem pela rota nova nem pela antiga
	r = adm.call(t, http.MethodPost, "/v1/nonconformities/"+ncID.String()+"/work-order", map[string]any{"title": "Outra"})
	require.Equal(t, http.StatusConflict, r.status, string(r.body))

	// concluir a O.S. emite work_order.done
	r = adm.call(t, http.MethodPost, "/v1/ops/service-orders/"+woID+"/step", map[string]any{"step": "completed"})
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var done int
	require.NoError(t, e.admin.QueryRow(ctx, `select count(*) from events where type = 'work_order.done' and aggregate_id = $1`, woID).Scan(&done))
	require.Equal(t, 1, done)

	// uma O.S. com apontamento para as próximas verificações
	r = adm.call(t, http.MethodPost, "/v1/ops/service-orders", map[string]any{
		"title": "Com apontamento", "vehicle_id": vehicleA.String(), "category": "Freios",
		"appointments": []any{map[string]any{"name": "Pastilha gasta", "category": "Freios"}}})
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	osID := r.json(t)["id"].(string)
	r = adm.call(t, http.MethodGet, "/v1/ops/service-orders/"+osID, nil)
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	apID := r.json(t)["appointments"].([]any)[0].(map[string]any)["id"].(string)

	// --- teste 8: outra empresa não lê nem altera -----------------------------------
	t.Run("isolamento entre empresas", func(t *testing.T) {
		for _, c := range []struct {
			method, path string
			body         any
		}{
			{http.MethodGet, "/v1/ops/service-orders/" + osID, nil},
			{http.MethodPatch, "/v1/ops/service-orders/" + osID, map[string]any{"sos": true}},
			{http.MethodPost, "/v1/ops/service-orders/" + osID + "/cancel", map[string]any{"reason": "invasão"}},
			{http.MethodPost, "/v1/ops/service-orders/" + osID + "/link-decision", map[string]any{"action": "keep"}},
			{http.MethodPost, "/v1/ops/service-orders/" + osID + "/appointments", map[string]any{"name": "x", "category": "y"}},
			{http.MethodPatch, "/v1/ops/service-order-appointments/" + apID, map[string]any{"status": "resolved"}},
		} {
			r := admB.call(t, c.method, c.path, c.body)
			require.Equal(t, http.StatusNotFound, r.status, c.method+" "+c.path+" "+string(r.body))
		}
		r := admB.call(t, http.MethodGet, "/v1/ops/service-orders", nil)
		require.Empty(t, r.json(t)["items"])
		r = admB.call(t, http.MethodGet, "/v1/ops/boards", nil)
		require.Empty(t, r.json(t)["items"].([]any)[0].(map[string]any)["cards"])

		// configuração do quadro: a de A não vaza e a de B não muda a de A
		r = adm.call(t, http.MethodPut, "/v1/ops/boards/settings",
			map[string]any{"settings": []any{map[string]any{"step": "open", "sla_minutes": 45, "wip_limit": 6}}})
		require.Equal(t, http.StatusOK, r.status, string(r.body))
		r = admB.call(t, http.MethodGet, "/v1/ops/boards/settings", nil)
		require.Equal(t, http.StatusOK, r.status, string(r.body))
		for _, s := range r.json(t)["settings"].([]any) {
			require.Nil(t, s.(map[string]any)["sla_minutes"])
			require.Nil(t, s.(map[string]any)["wip_limit"])
		}
		r = admB.call(t, http.MethodPut, "/v1/ops/boards/settings",
			map[string]any{"settings": []any{map[string]any{"step": "open", "sla_minutes": 5}}})
		require.Equal(t, http.StatusOK, r.status, string(r.body))
		r = adm.call(t, http.MethodGet, "/v1/ops/boards/settings", nil)
		first := r.json(t)["settings"].([]any)[0].(map[string]any)
		require.EqualValues(t, 45, first["sla_minutes"])
		require.EqualValues(t, 6, first["wip_limit"])

		// a O.S. e o apontamento de A seguem intactos
		r = adm.call(t, http.MethodGet, "/v1/ops/service-orders/"+osID, nil)
		require.Equal(t, "open", r.json(t)["order"].(map[string]any)["step"])
		require.Equal(t, "unresolved", r.json(t)["appointments"].([]any)[0].(map[string]any)["status"])
	})

	// --- portão da Central de controle ------------------------------------------------
	t.Run("módulo desligado responde 403 nas rotas novas", func(t *testing.T) {
		// rotas novas funcionam com o módulo ligado (sem política publicada)
		r := adm.call(t, http.MethodPatch, "/v1/ops/service-orders/"+osID, map[string]any{"sos": true})
		require.Equal(t, http.StatusOK, r.status, string(r.body))

		cur := adm.call(t, http.MethodGet, "/v1/access/policy", nil).json(t)
		body := map[string]any{"document": map[string]any{"modules": map[string]any{
			access.KeyServicos: false, access.KeyGestaoDiaria: false}}}
		if d, ok := cur["draft"].(map[string]any); ok {
			body["expected_updated_at"] = d["updated_at"]
		}
		require.Equal(t, 200, adm.call(t, http.MethodPut, "/v1/access/policy/draft", body).status)
		pub := adm.call(t, http.MethodPost, "/v1/access/policy/draft/publish", map[string]any{"note": "desligar O.S.", "password": testPassword})
		require.Equal(t, 200, pub.status, string(pub.body))

		for _, c := range []struct {
			method, path string
			body         any
		}{
			{http.MethodGet, "/v1/ops/service-orders/" + osID, nil},
			{http.MethodPatch, "/v1/ops/service-orders/" + osID, map[string]any{"sos": false}},
			{http.MethodPost, "/v1/ops/service-orders/" + osID + "/cancel", map[string]any{"reason": "x"}},
			{http.MethodPost, "/v1/ops/service-orders/" + osID + "/link-decision", map[string]any{"action": "keep"}},
			{http.MethodPost, "/v1/ops/service-orders/" + osID + "/appointments", map[string]any{"name": "x", "category": "y"}},
			{http.MethodPatch, "/v1/ops/service-order-appointments/" + apID, map[string]any{"status": "resolved"}},
			{http.MethodGet, "/v1/ops/boards/settings", nil},
			{http.MethodPut, "/v1/ops/boards/settings", map[string]any{"settings": []any{map[string]any{"step": "open", "sla_minutes": 1}}}},
		} {
			r := adm.call(t, c.method, c.path, c.body)
			require.Equal(t, http.StatusForbidden, r.status, c.method+" "+c.path+" "+string(r.body))
			require.Equal(t, "module_disabled", r.problemCode(t))
		}
		// nada mudou por baixo
		var sos bool
		var step string
		require.NoError(t, e.admin.QueryRow(ctx, `select sos, step from service_orders where id = $1`, osID).Scan(&sos, &step))
		require.True(t, sos)
		require.Equal(t, "open", step)
	})
}
