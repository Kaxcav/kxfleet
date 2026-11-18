package checklist_test

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// Ligação da regra de categoria (configuração de Ordem de Serviço) com os dois pontos de
// criação que moram neste pacote: a O.S. automática do checklist (ingestão) e a O.S. aberta
// pela não conformidade.

func addCategoryRule(t *testing.T, env *testEnv, tenant uuid.UUID, name string, executor, responsible uuid.UUID) {
	t.Helper()
	_, err := env.admin.Exec(context.Background(), `
		insert into os_setup_categories (tenant_id, name, color, rule_enabled, executor_mode, executor_user_ids, responsible_id)
		values ($1, $2, '#007bff', true, 'specific', $3::uuid[], $4)`,
		tenant, name, []uuid.UUID{executor}, responsible)
	require.NoError(t, err)
}

func TestLigacaoRegraDeCategoriaNaIngestaoDeChecklist(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	fx.versionID = publishTemplate(t, env, fx, "Apontamentos O.S.", newOSSchema())
	ctx := context.Background()
	// "FREIOS" no cadastro da empresa (caixa diferente da que o checklist produz: "Freios")
	addCategoryRule(t, env, fx.tenantA, "FREIOS", fx.manager.id, fx.admin.id)

	at := time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC)
	cl := mkChecklist(t, fx, fx.vehicleAID, at, []map[string]any{sItem("ap0", "nok", osValue("a1"))})
	r := postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, cl))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	br := parseBatchResult(t, r.body)
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)

	var cat string
	var exec, resp *uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx, `select category, executor_id, responsible_id from service_orders`).Scan(&cat, &exec, &resp))
	require.Equal(t, "FREIOS", cat, "categoria ajustada para o nome cadastrado")
	require.NotNil(t, exec)
	require.Equal(t, fx.manager.id, *exec, "a regra definiu o executor")
	require.NotNil(t, resp)
	require.Equal(t, fx.admin.id, *resp)
	var apCat string
	require.NoError(t, env.admin.QueryRow(ctx, `select category from service_order_appointments`).Scan(&apCat))
	require.Equal(t, "FREIOS", apCat)

	// reenvio: devolve o mesmo aceite, não abre outra O.S. nem repete o histórico da regra
	r = postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, cl))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	require.Len(t, parseBatchResult(t, r.body).Accepted, 1)
	var orders, assigned int
	require.NoError(t, env.admin.QueryRow(ctx, `select count(*) from service_orders`).Scan(&orders))
	require.Equal(t, 1, orders)
	require.NoError(t, env.admin.QueryRow(ctx, `select count(*) from service_order_history where kind in ('executor_assigned','responsible_assigned')`).Scan(&assigned))
	require.Equal(t, 2, assigned)
}

func TestLigacaoRegraDeCategoriaQueFalhaNaoDerrubaAIngestao(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	fx.versionID = publishTemplate(t, env, fx, "Apontamentos O.S.", newOSSchema())
	ctx := context.Background()
	// regra de grupo com leilão apontando para um usuário que depois some: a regra não pode abortar a ingestão
	var ghost uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx, `insert into users (email, name) values ('fantasma@x.test','Fantasma') returning id`).Scan(&ghost))
	_, err := env.admin.Exec(ctx, `
		insert into os_setup_categories (tenant_id, name, color, rule_enabled, executor_mode, executor_user_ids, first_accept)
		values ($1, 'Freios', '#007bff', true, 'group', $2::uuid[], true)`, fx.tenantA, []uuid.UUID{ghost})
	require.NoError(t, err)
	// candidato de leilão exige usuário existente; o gatilho abaixo força um erro dentro da regra
	_, err = env.admin.Exec(ctx, `
		create or replace function ligacao_quebra() returns trigger language plpgsql as $$ begin raise exception 'quebra de teste'; end $$;
		create trigger ligacao_quebra before insert on os_auction_candidates for each row execute function ligacao_quebra();`)
	require.NoError(t, err)

	at := time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC)
	cl := mkChecklist(t, fx, fx.vehicleAID, at, []map[string]any{sItem("ap0", "nok", osValue("a1"))})
	r := postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, cl))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	br := parseBatchResult(t, r.body)
	require.Len(t, br.Accepted, 1, "%+v", br.Rejected)
	var orders, appts int
	require.NoError(t, env.admin.QueryRow(ctx, `select count(*) from service_orders`).Scan(&orders))
	require.NoError(t, env.admin.QueryRow(ctx, `select count(*) from service_order_appointments`).Scan(&appts))
	require.Equal(t, 1, orders, "a O.S. nasceu mesmo com a regra falhando")
	require.Equal(t, 1, appts)
}

func TestLigacaoRegraDeCategoriaNaOSDaNaoConformidade(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()
	items := []map[string]any{
		{"section_code": "cabine", "item_code": "luzes", "answer": "nok"},
	}
	c1 := mkChecklist(t, fx, fx.vehicleAID, time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC), items)
	r := postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, c1))
	require.Equal(t, http.StatusOK, r.status, string(r.body))
	var ncID string
	require.NoError(t, env.admin.QueryRow(ctx, `select id from nonconformities where tenant_id = $1`, fx.tenantA).Scan(&ncID))
	// categoria da O.S. aberta pela NC (rótulo da categoria da NC ou "Geral"): cadastra a regra para ela
	var want string
	require.NoError(t, env.admin.QueryRow(ctx, `
		select coalesce((select nullif(btrim(c.label), '') from nonconformities n join nc_categories c on c.id = n.nc_category_id where n.id = $1), 'Geral')`, ncID).Scan(&want))
	addCategoryRule(t, env, fx.tenantA, want, fx.manager.id, fx.admin.id)

	mgrCookie, mgrCSRF := loginWeb(t, env, fx.manager.email)
	r = doReq(t, env, http.MethodPost, "/v1/nonconformities/"+ncID+"/work-order",
		map[string]any{"title": "Trocar luz do farol"}, webHdrs(mgrCookie, mgrCSRF))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	var exec, resp *uuid.UUID
	require.NoError(t, env.admin.QueryRow(ctx, `select executor_id, responsible_id from service_orders where nc_id = $1`, ncID).Scan(&exec, &resp))
	require.NotNil(t, exec)
	require.Equal(t, fx.manager.id, *exec)
	require.NotNil(t, resp)
	require.Equal(t, fx.admin.id, *resp)
}
