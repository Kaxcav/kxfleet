package ops_test

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
)

func TestCadastrosAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	var partnerID, tenantA, tenantB, unitA uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-cad', 'Parceiro Cad') returning id`).Scan(&partnerID))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-cad-a', 'Tenant Cad A') returning id`, partnerID).Scan(&tenantA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-cad-b', 'Tenant Cad B') returning id`, partnerID).Scan(&tenantB))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-CAD', 'Unidade Cadastros') returning id`, tenantA).Scan(&unitA))

	scopeA := kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID}
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}

	d1, err := env.svc.CreateDriver(ctx, scopeA, ops.DriverRecord{
		Name:         "Maria Souza",
		CPFMasked:    "***.111.222-**",
		CNHNumber:    "12345678900",
		CNHCategory:  "E",
		CNHExpiresAt: "2029-05-10",
		Phone:        "(11) 90000-0000",
		Status:       "active",
		Score:        95,
	}, unitA.String())
	require.NoError(t, err)
	require.NotEmpty(t, d1.ID)
	require.Equal(t, "Unidade Cadastros", d1.UnitName)
	require.Equal(t, "active", d1.Status)
	require.Equal(t, 95, d1.Score)
	require.Equal(t, "2029-05-10", d1.CNHExpiresAt)
	require.Equal(t, 0, d1.InspectionsCount)

	_, err = env.svc.CreateDriver(ctx, scopeA, ops.DriverRecord{
		Name: "",
	}, unitA.String())
	require.Error(t, err)

	d2, err := env.svc.CreateDriver(ctx, scopeA, ops.DriverRecord{
		Name:   "Carlos Lima",
		Status: "x",
		Score:  999,
	}, unitA.String())
	require.NoError(t, err)
	require.NotEmpty(t, d2.ID)
	require.Equal(t, "active", d2.Status)
	require.Equal(t, 100, d2.Score)

	d3, err := env.svc.CreateDriver(ctx, scopeA, ops.DriverRecord{
		Name:         "Ana Silva",
		CNHExpiresAt: "",
	}, "")
	require.NoError(t, err)
	require.NotEmpty(t, d3.ID)
	require.Equal(t, "", d3.UnitName)
	require.Equal(t, "", d3.CNHExpiresAt)

	drivers, err := env.svc.ListDrivers(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, drivers, 3)
	require.Equal(t, "Ana Silva", drivers[0].Name)
	require.Equal(t, "Carlos Lima", drivers[1].Name)
	require.Equal(t, "Maria Souza", drivers[2].Name)

	tpl1, err := env.svc.CreateCommTemplate(ctx, scopeA, ops.CommTemplate{
		Name:         "Alerta de bloqueio",
		Channel:      "whatsapp",
		EventTrigger: "vehicle.blocked",
		Subject:      "Bloqueio",
		BodyTemplate: "Veículo {{plate}} bloqueado",
		Variables:    []string{"plate"},
	})
	require.NoError(t, err)
	require.NotEmpty(t, tpl1.ID)
	require.Equal(t, "whatsapp", tpl1.Channel)
	require.Len(t, tpl1.Variables, 1)
	require.NotEmpty(t, tpl1.UpdatedAt)

	tpl2, err := env.svc.CreateCommTemplate(ctx, scopeA, ops.CommTemplate{
		Name:    "Notificação de manutenção",
		Channel: "invalid",
	})
	require.NoError(t, err)
	require.NotEmpty(t, tpl2.ID)
	require.Equal(t, "email", tpl2.Channel)

	_, err = env.svc.CreateCommTemplate(ctx, scopeA, ops.CommTemplate{
		Name: "",
	})
	require.Error(t, err)

	templates, err := env.svc.ListCommTemplates(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, templates, 2)

	job1, err := env.svc.CreateUploadJob(ctx, scopeA, ops.BulkUploadJob{
		Entity:        "vehicles",
		Filename:      "frota.xlsx",
		TotalRows:     100,
		ProcessedRows: 98,
		ErrorRows:     2,
		Status:        "completed",
	})
	require.NoError(t, err)
	require.NotEmpty(t, job1.ID)
	require.Equal(t, "completed", job1.Status)
	require.Equal(t, 100, job1.TotalRows)
	require.NotEmpty(t, job1.CreatedAt)

	_, err = env.svc.CreateUploadJob(ctx, scopeA, ops.BulkUploadJob{
		Filename: "",
	})
	require.Error(t, err)

	job2, err := env.svc.CreateUploadJob(ctx, scopeA, ops.BulkUploadJob{
		Filename: "motoristas.csv",
		Status:   "invalid",
	})
	require.NoError(t, err)
	require.NotEmpty(t, job2.ID)
	require.Equal(t, "pending", job2.Status)

	jobs, err := env.svc.ListUploadJobs(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, jobs, 2)

	driversB, err := env.svc.ListDrivers(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, driversB, "tenant B não deve enxergar condutores do tenant A")

	templatesB, err := env.svc.ListCommTemplates(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, templatesB, "tenant B não deve enxergar templates do tenant A")

	jobsB, err := env.svc.ListUploadJobs(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, jobsB, "tenant B não deve enxergar upload jobs do tenant A")
}
