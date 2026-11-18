package ops_test

// Central de controle nos serviços do ops: ia.abrir_nc (revisão de detecção) e
// auto.robos (execução de robô). As rotas são cobertas em internal/access.

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/access"
	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
)

func TestAccessPolicyOnVisionReviewAndRobots(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)
	env.svc.SetPolicy(access.NewService(env.pools))

	var partnerID, tenantA, unitA, vehicleID, templateID, versionID, reviewerID, photoID uuid.UUID
	now := time.Now().UTC()
	chk := uuid.New()
	exec := func(sql string, args ...any) {
		t.Helper()
		_, err := env.pools.Worker.Exec(ctx, sql, args...)
		require.NoError(t, err)
	}
	row := func(dst *uuid.UUID, sql string, args ...any) {
		t.Helper()
		require.NoError(t, env.pools.Worker.QueryRow(ctx, sql, args...).Scan(dst))
	}
	row(&partnerID, `insert into partners (slug, name) values ('partner-acc','Parceiro Acc') returning id`)
	row(&tenantA, `insert into tenants (partner_id, slug, name) values ($1,'tenant-acc','Tenant Acc') returning id`, partnerID)
	row(&unitA, `insert into units (tenant_id, code, name) values ($1,'ACC','Pátio') returning id`, tenantA)
	row(&reviewerID, `insert into users (email, name) values ('revisor.acc@kxfleet.local','Revisor') returning id`)
	row(&vehicleID, `insert into vehicles (tenant_id, unit_id, plate, kind) values ($1,$2,'ACC1A23','truck') returning id`, tenantA, unitA)
	row(&templateID, `insert into checklist_templates (tenant_id, name, kind, status, current_version) values ($1,'T','pre_trip','active',1) returning id`, tenantA)
	row(&versionID, `insert into checklist_template_versions (tenant_id, template_id, version, status, schema) values ($1,$2,1,'published','{"sections":[]}'::jsonb) returning id`, tenantA, templateID)
	exec(`insert into checklists (id, tenant_id, unit_id, template_version_id, client_id, result, started_at, completed_at, payload_hash)
	      values ($1,$2,$3,$4,$5,'approved_with_restrictions',$6,$6,'\x01')`, chk, tenantA, unitA, versionID, uuid.New(), now)
	exec(`insert into checklist_vehicles (checklist_id, completed_at, vehicle_id, tenant_id, role) values ($1,$2,$3,$4,'primary')`, chk, now, vehicleID, tenantA)
	row(&photoID, `insert into checklist_photos (tenant_id, checklist_id, completed_at, item_code, object_key, sha256, bytes, content_type, status)
	      values ($1,$2,$3,'freio','k/a.png','\x00',10,'image/png','uploaded') returning id`, tenantA, chk, now)

	scope := kxdb.Scope{TenantID: tenantA, UserID: reviewerID, PartnerID: partnerID}
	newDetection := func() string {
		var id uuid.UUID
		row(&id, `insert into vision_detections (tenant_id, checklist_id, completed_at, photo_id, item_code, provider, label, score, severity)
		          values ($1,$2,$3,$4,'freio','builtin-quality','foto_ilegivel',0.9,'critical') returning id`, tenantA, chk, now, photoID)
		return id.String()
	}
	setPolicy := func(version int, doc string) {
		exec(`update access_policy_versions set status='superseded', superseded_at=now() where tenant_id=$1 and status='published'`, tenantA)
		exec(`insert into access_policy_versions (tenant_id, version, status, document, note, published_at)
		      values ($1,$2,'published',$3::jsonb,'t',now())`, tenantA, version, doc)
	}
	ncCount := func() int {
		var n int
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `select count(*) from nonconformities where tenant_id=$1`, tenantA).Scan(&n))
		return n
	}

	// 1. ia.abrir_nc desligada: confirmar NÃO abre NC (o achado fica confirmado)
	setPolicy(1, `{"modules":{"ia.abrir_nc":false}}`)
	off, err := env.svc.ReviewVisionDetection(ctx, scope, newDetection(), "confirm")
	require.NoError(t, err)
	require.Equal(t, "confirmed", off.Status)
	require.Empty(t, off.NCID)
	require.Equal(t, 0, ncCount())

	// a mãe desligada vale para a filha
	setPolicy(2, `{"modules":{"ia.inspecao_visual":false}}`)
	off, err = env.svc.ReviewVisionDetection(ctx, scope, newDetection(), "confirm")
	require.NoError(t, err)
	require.Empty(t, off.NCID)
	require.Equal(t, 0, ncCount())

	// rejeitar nunca abre NC e não depende da chave
	rej, err := env.svc.ReviewVisionDetection(ctx, scope, newDetection(), "reject")
	require.NoError(t, err)
	require.Equal(t, "rejected", rej.Status)

	// 2. sem a chave desligada: abre NC como hoje
	setPolicy(3, `{}`)
	on, err := env.svc.ReviewVisionDetection(ctx, scope, newDetection(), "confirm")
	require.NoError(t, err)
	require.NotEmpty(t, on.NCID)
	require.Equal(t, 1, ncCount())

	// 3. robôs: auto.robos desligada → não executa, nada é criado
	exec(`insert into memberships (user_id, scope_type, scope_id, tenant_id, role) values ($1,'tenant',$2,$2,'manager')`, reviewerID, tenantA)
	robot, err := env.svc.CreateRobot(ctx, scope, ops.AutomationRobot{
		Name: "Aviso diário", Enabled: true,
		Nodes: []ops.RobotNode{
			{NodeKind: "trigger", Type: "schedule", Config: map[string]any{"time": "08:00", "weekdays": []any{}}},
			{NodeKind: "action", Type: "send_notification", Config: map[string]any{"branch": "yes", "user_ids": []any{reviewerID.String()}, "title": "Oi", "body": "Teste"}},
		},
	})
	require.NoError(t, err)
	orders := func() int {
		var n int
		require.NoError(t, env.pools.Worker.QueryRow(ctx, `select count(*) from notifications where tenant_id=$1 and payload->>'kind' = 'robot'`, tenantA).Scan(&n))
		return n
	}
	setPolicy(4, `{"modules":{"auto.robos":false}}`)
	res, err := env.svc.ExecuteRobot(ctx, scope, robot.ID)
	require.NoError(t, err)
	require.False(t, res.Executed)
	require.Contains(t, res.Detail, "Central de controle")
	require.Equal(t, 0, orders())
	listed, err := env.svc.ListRobots(ctx, scope)
	require.NoError(t, err)
	require.Len(t, listed, 1, "o cadastro de robôs continua visível")

	// mod.orquestrador desligado derruba auto.robos (mãe)
	setPolicy(5, `{"modules":{"mod.orquestrador":false}}`)
	res, err = env.svc.ExecuteRobot(ctx, scope, robot.ID)
	require.NoError(t, err)
	require.False(t, res.Executed)

	// religado: executa de verdade e avisa
	setPolicy(6, `{}`)
	res, err = env.svc.ExecuteRobot(ctx, scope, robot.ID)
	require.NoError(t, err)
	require.True(t, res.Executed, res.Detail)
	require.Equal(t, 1, orders())

	// 4. política ilegível: nenhuma das duas operações segue em frente às cegas
	admin, err := pgx.Connect(ctx, env.adminURL)
	require.NoError(t, err)
	defer func() { _ = admin.Close(ctx) }()
	_, err = admin.Exec(ctx, `alter table access_policy_versions rename to access_policy_versions_off`)
	require.NoError(t, err)
	defer func() {
		_, _ = admin.Exec(ctx, `alter table access_policy_versions_off rename to access_policy_versions`)
	}()
	_, err = env.svc.ExecuteRobot(ctx, scope, robot.ID)
	require.Error(t, err)
	require.True(t, errors.Is(err, access.ErrUnavailable))
	_, err = env.svc.ReviewVisionDetection(ctx, scope, newDetection(), "confirm")
	require.True(t, errors.Is(err, access.ErrUnavailable))
}
