package checklist_test

// Central de controle na ingestão: auto.os_por_apontamento, auto.campo_customizado e
// auto.bloqueio_veiculo. Desligada, a automação não acontece e a NC/checklist seguem
// normais; falha ao ler a política NUNCA derruba o checklist.

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func accessIngestSchema() map[string]any {
	return map[string]any{"sections": []any{map[string]any{"code": "s", "label": "Seção", "items": []any{
		map[string]any{"code": "ap", "label": "Apontamentos", "type": "os_appointment", "nc_category_code": "FREIOS",
			"config": map[string]any{"appointments": []any{map[string]any{"code": "a1", "label": "Lanterna"}}}},
		map[string]any{"code": "freio", "label": "Freio", "type": "ok_nok", "severity": "critical",
			"nc_category_code": "FREIOS", "blocks_vehicle_on_nok": true},
		map[string]any{"code": "hm", "label": "Odômetro", "type": "hour_meter", "update_custom_field_code": "odometer_km"},
		map[string]any{"code": "hm2", "label": "Horas do motor", "type": "hour_meter", "update_custom_field_code": "horas_motor"},
	}}}}
}

// setPolicy publica direto no banco (sem passar pela API) a política do tenant.
func setPolicy(t *testing.T, env *testEnv, tenant uuid.UUID, version int, doc map[string]any) {
	t.Helper()
	ctx := context.Background()
	raw, err := json.Marshal(map[string]any{"modules": doc})
	require.NoError(t, err)
	_, err = env.admin.Exec(ctx, `update access_policy_versions set status='superseded', superseded_at=now()
		where tenant_id=$1 and status='published'`, tenant)
	require.NoError(t, err)
	_, err = env.admin.Exec(ctx, `insert into access_policy_versions (tenant_id, version, status, document, note, published_at)
		values ($1,$2,'published',$3::jsonb,'teste',now())`, tenant, version, string(raw))
	require.NoError(t, err)
}

type ingestOutcome struct {
	accepted        bool
	ncs, orders     int
	odometer        *int
	horasMotor      *string
	vehicleStatus   string
	blockAuditCount int
}

func TestAccessPolicyOnIngestion(t *testing.T) {
	env := newTestEnv(t)
	fx := seedFixture(t, env)
	ctx := context.Background()
	_, err := env.admin.Exec(ctx,
		`insert into custom_field_defs (tenant_id, code, label, entity, field_type)
		 values ($1, 'horas_motor', 'Horas do motor', 'vehicle', 'DECIMAL')`, fx.tenantA)
	require.NoError(t, err)
	fx.versionID = publishTemplate(t, env, fx, "Central de controle", accessIngestSchema())

	at := time.Date(2026, 11, 4, 8, 0, 0, 0, time.UTC)
	n := 0
	// ingere um checklist com os três efeitos possíveis num veículo novo e mede o resultado
	ingest := func(t *testing.T) ingestOutcome {
		t.Helper()
		n++
		var vehicleID uuid.UUID
		require.NoError(t, env.admin.QueryRow(ctx,
			`insert into vehicles (tenant_id, unit_id, plate, kind) values ($1,$2,$3,'truck') returning id`,
			fx.tenantA, fx.unitA, "ACC"+string(rune('A'+n))+"1B23").Scan(&vehicleID))
		cl := mkChecklist(t, fx, vehicleID, at.Add(time.Duration(n)*time.Hour), []map[string]any{
			sItem("ap", "nok", osValue("a1")),
			sItem("freio", "nok", nil),
			sItem("hm", "ok", map[string]any{"value_number": 5000.0}),
			sItem("hm2", "ok", map[string]any{"value_number": 12.5}),
		})
		r := postBatch(t, env, fx.inspectorTok, mkBatch(t, fx.inspectorDev, cl))
		require.Equal(t, 200, r.status, string(r.body))
		br := parseBatchResult(t, r.body)
		out := ingestOutcome{accepted: len(br.Accepted) == 1}
		require.Len(t, br.Rejected, 0, "%+v", br.Rejected)
		require.NoError(t, env.admin.QueryRow(ctx, `select count(*) from nonconformities where vehicle_id=$1`, vehicleID).Scan(&out.ncs))
		require.NoError(t, env.admin.QueryRow(ctx, `select count(*) from service_orders where vehicle_id=$1`, vehicleID).Scan(&out.orders))
		require.NoError(t, env.admin.QueryRow(ctx,
			`select odometer_km, metadata->'custom_fields'->>'horas_motor', status from vehicles where id=$1`, vehicleID).
			Scan(&out.odometer, &out.horasMotor, &out.vehicleStatus))
		require.NoError(t, env.admin.QueryRow(ctx,
			`select count(*) from audit_log where action='checklist.vehicle_block_auto' and target_id=$1`, vehicleID).Scan(&out.blockAuditCount))
		return out
	}
	hasOdo := func(o ingestOutcome) bool { return o.odometer != nil && *o.odometer == 5000 }

	t.Run("sem política publicada: tudo acontece como hoje", func(t *testing.T) {
		o := ingest(t)
		require.True(t, o.accepted)
		require.Equal(t, 2, o.ncs)
		require.Equal(t, 1, o.orders)
		require.True(t, hasOdo(o))
		require.NotNil(t, o.horasMotor)
		require.Equal(t, "blocked", o.vehicleStatus)
		require.Equal(t, 1, o.blockAuditCount)
	})

	t.Run("auto.os_por_apontamento desligada: NC abre, O.S. não", func(t *testing.T) {
		setPolicy(t, env, fx.tenantA, 1, map[string]any{"auto.os_por_apontamento": false})
		o := ingest(t)
		require.True(t, o.accepted)
		require.Equal(t, 2, o.ncs, "a NC é aberta normalmente")
		require.Equal(t, 0, o.orders)
		require.True(t, hasOdo(o))
		require.NotNil(t, o.horasMotor)
		require.Equal(t, "blocked", o.vehicleStatus)
	})

	t.Run("auto.campo_customizado desligada: odômetro e campos intactos", func(t *testing.T) {
		setPolicy(t, env, fx.tenantA, 2, map[string]any{"auto.campo_customizado": false})
		o := ingest(t)
		require.True(t, o.accepted)
		require.Equal(t, 2, o.ncs)
		require.Equal(t, 1, o.orders)
		require.False(t, hasOdo(o), "odômetro não atualiza")
		require.Nil(t, o.horasMotor, "campo customizado não atualiza")
		require.Equal(t, "blocked", o.vehicleStatus)
	})

	t.Run("auto.bloqueio_veiculo desligada: veículo não bloqueia", func(t *testing.T) {
		setPolicy(t, env, fx.tenantA, 3, map[string]any{"auto.bloqueio_veiculo": false})
		o := ingest(t)
		require.True(t, o.accepted)
		require.Equal(t, 2, o.ncs, "a NC é aberta normalmente")
		require.Equal(t, 1, o.orders)
		require.True(t, hasOdo(o))
		require.Equal(t, "active", o.vehicleStatus)
		require.Equal(t, 0, o.blockAuditCount)
	})

	t.Run("outra empresa não é afetada pela política desta", func(t *testing.T) {
		// tenant B tem política própria (vazia): a política da A não vaza
		var pol int
		require.NoError(t, env.admin.QueryRow(ctx, `select count(*) from access_policy_versions where tenant_id=$1`, fx.tenantB).Scan(&pol))
		require.Equal(t, 0, pol)
	})

	t.Run("política ilegível: checklist aceito, automações tratadas como desligadas", func(t *testing.T) {
		setPolicy(t, env, fx.tenantA, 4, map[string]any{})
		_, err := env.admin.Exec(ctx, `alter table access_policy_versions rename to access_policy_versions_off`)
		require.NoError(t, err)
		defer func() {
			_, rerr := env.admin.Exec(ctx, `alter table access_policy_versions_off rename to access_policy_versions`)
			require.NoError(t, rerr)
		}()
		o := ingest(t)
		require.True(t, o.accepted, "a política nunca derruba o checklist")
		require.Equal(t, 2, o.ncs, "só o essencial acontece")
		require.Equal(t, 0, o.orders)
		require.False(t, hasOdo(o))
		require.Nil(t, o.horasMotor)
		require.Equal(t, "active", o.vehicleStatus)
	})

	t.Run("religar: publicar política vazia devolve as automações", func(t *testing.T) {
		setPolicy(t, env, fx.tenantA, 5, map[string]any{})
		o := ingest(t)
		require.True(t, o.accepted)
		require.Equal(t, 2, o.ncs)
		require.Equal(t, 1, o.orders)
		require.True(t, hasOdo(o))
		require.Equal(t, "blocked", o.vehicleStatus)
	})
}
