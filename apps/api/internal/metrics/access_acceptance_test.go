package metrics_test

// Central de controle (mod.alertas): com o módulo desligado nenhuma regra de alerta
// dispara (por evento nem por varredura de tempo); religado, volta a disparar.

import (
	"context"
	"net/http"
	"testing"

	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/access"
)

func TestAccessPolicyAlertsDoNotFire(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()
	env.alerts.SetPolicy(access.NewService(env.pools))
	drain(t, env)

	cookie, csrf := loginWeb(t, env, fx.admin.email)
	r := doReq(t, env, http.MethodPost, "/v1/alert-rules",
		map[string]any{"name": "NC crítica", "type": "critical_nc", "channels": []string{"inapp"}},
		webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))
	r = doReq(t, env, http.MethodPost, "/v1/alert-rules",
		map[string]any{"name": "Sem checklist", "type": "no_checklist_days", "params": map[string]any{"days": 1}, "channels": []string{"inapp"}},
		webHdrs(cookie, csrf))
	require.Equal(t, http.StatusCreated, r.status, string(r.body))

	alerts := func() int {
		var n int
		require.NoError(t, env.admin.QueryRow(ctx, `select count(*) from alerts where tenant_id=$1`, fx.tenantA).Scan(&n))
		return n
	}
	setPolicy := func(version int, doc string) {
		_, err := env.admin.Exec(ctx, `update access_policy_versions set status='superseded', superseded_at=now() where tenant_id=$1 and status='published'`, fx.tenantA)
		require.NoError(t, err)
		_, err = env.admin.Exec(ctx, `insert into access_policy_versions (tenant_id, version, status, document, note, published_at)
			values ($1,$2,'published',$3::jsonb,'t',now())`, fx.tenantA, version, doc)
		require.NoError(t, err)
	}

	// mod.alertas desligado: NC crítica chega, evento é consumido e nenhuma regra dispara
	setPolicy(1, `{"modules":{"mod.alertas":false}}`)
	postChecklist(t, env, fx, nokItems("freio_servico"))
	drain(t, env)
	require.Equal(t, 0, alerts())
	// a regra por tempo também não dispara
	require.NoError(t, env.alerts.SweepNoChecklistRules(ctx))
	require.Equal(t, 0, alerts())
	// os dados continuam: a NC existe e a regra continua cadastrada
	var ncs, rules int
	require.NoError(t, env.admin.QueryRow(ctx, `select count(*) from nonconformities where tenant_id=$1`, fx.tenantA).Scan(&ncs))
	require.NoError(t, env.admin.QueryRow(ctx, `select count(*) from alert_rules where tenant_id=$1`, fx.tenantA).Scan(&rules))
	require.Greater(t, ncs, 0)
	require.Equal(t, 2, rules)

	// religado: a regra por evento volta a disparar
	setPolicy(2, `{}`)
	postChecklist(t, env, fx, nokItems("freio_servico"))
	drain(t, env)
	require.Equal(t, 1, alerts())

}
