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
		Channel:      "sms",
		EventTrigger: "vehicle.blocked",
		Subject:      "Bloqueio",
		BodyTemplate: "Veículo {{plate}} bloqueado",
		Variables:    []string{"plate"},
	})
	require.NoError(t, err)
	require.NotEmpty(t, tpl1.ID)
	require.Equal(t, "sms", tpl1.Channel)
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

	// Importação real de veículos: resolve unidade por nome e por código, pula
	// linha em branco, e isola placa duplicada (savepoint) e tipo inválido como
	// erros de linha sem abortar o lote.
	vehicleJob, vehicleErrs, err := env.svc.ImportRegistry(ctx, scopeA, "vehicles", "frota.xlsx", [][]string{
		{"placa", "tipo", "marca", "unidade", "status"},
		{"IMP1A23", "caminhão", "Volvo", "Unidade Cadastros", "ativo"},
		{"IMP2B34", "carreta", "Randon", "UND-CAD", "ativo"},
		{"", "", "", "", ""},
		{"IMP1A23", "van", "Fiat", "", "ativo"},
		{"IMP3C45", "foguete", "X", "", "ativo"},
	})
	require.NoError(t, err)
	require.NotEmpty(t, vehicleJob.ID)
	require.Equal(t, "vehicles", vehicleJob.Entity)
	require.Equal(t, "completed", vehicleJob.Status)
	require.Equal(t, 2, vehicleJob.ProcessedRows)
	require.Equal(t, 2, vehicleJob.ErrorRows)
	require.Equal(t, 4, vehicleJob.TotalRows)
	require.Len(t, vehicleErrs, 2)
	require.Equal(t, 5, vehicleErrs[0].Line)
	require.Equal(t, 6, vehicleErrs[1].Line)

	var importedUnit string
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`select unit_id::text from vehicles where tenant_id = $1 and plate = 'IMP1A23'`, tenantA).Scan(&importedUnit))
	require.Equal(t, unitA.String(), importedUnit)

	// Importação real de motoristas: mascara CPF, normaliza data DD/MM/YYYY e
	// reporta nome ausente, data inválida e unidade inexistente por linha.
	driverJob, driverErrs, err := env.svc.ImportRegistry(ctx, scopeA, "drivers", "motoristas.csv", [][]string{
		{"nome", "email", "cpf", "cnh_validade", "unidade", "status"},
		{"Pedro Rocha", "pedro@empresa.com.br", cpfForAcceptance("314159265"), "20/03/2028", "UND-CAD", "ativo"},
		{"", "", "", "", "", "x"},
		{"Lucia", "lucia@empresa.com.br", "", "32/13/2000", "", "ativo"},
		{"Rita", "rita@empresa.com.br", "", "", "Inexistente", "ativo"},
	})
	require.NoError(t, err)
	require.Equal(t, "completed", driverJob.Status)
	require.Equal(t, 1, driverJob.ProcessedRows)
	require.Equal(t, 3, driverJob.ErrorRows)
	require.Equal(t, 4, driverJob.TotalRows)
	require.Len(t, driverErrs, 3)

	var cpfStored, cnhStored string
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`select cpf_masked, coalesce(to_char(cnh_expires_at, 'YYYY-MM-DD'), '') from drivers where tenant_id = $1 and name = 'Pedro Rocha'`, tenantA).Scan(&cpfStored, &cnhStored))
	require.Equal(t, "***.159.265-**", cpfStored)
	require.Equal(t, "2028-03-20", cnhStored)

	// Guardas que falham antes de abrir transação: não geram job.
	_, _, err = env.svc.ImportRegistry(ctx, scopeA, "vehicles", "vazio.xlsx", [][]string{{"placa"}})
	require.Error(t, err)
	_, _, err = env.svc.ImportRegistry(ctx, scopeA, "clientes", "x.csv", [][]string{{"a"}, {"b"}})
	require.Error(t, err)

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

	tplEmail, err := env.svc.CreateCommTemplate(ctx, scopeA, ops.CommTemplate{
		Name:         "Aviso de veículo",
		Channel:      "email",
		EventTrigger: "vehicle.blocked",
		Subject:      "Olá {{nome}}",
		BodyTemplate: "Veículo {{placa}}",
		Variables:    []string{"nome", "placa"},
	})
	require.NoError(t, err)

	err = env.svc.SendCommTemplate(ctx, scopeA, tplEmail.ID, "cliente@exemplo.com", map[string]string{
		"nome":  "Ana",
		"placa": "XYZ",
	})
	require.NoError(t, err)
	require.Len(t, env.email.sent, 1)
	require.Equal(t, "cliente@exemplo.com", env.email.sent[0].To)
	require.Equal(t, "Olá Ana", env.email.sent[0].Subject)
	require.Contains(t, env.email.sent[0].HTML, "XYZ")

	require.Error(t, env.svc.SendCommTemplate(ctx, scopeA, tpl1.ID, "cliente@exemplo.com", nil))
	require.Error(t, env.svc.SendCommTemplate(ctx, scopeA, tplEmail.ID, "invalido", nil))
	require.ErrorIs(t, env.svc.SendCommTemplate(ctx, scopeA, uuid.NewString(), "cliente@exemplo.com", nil), ops.ErrNotFound)
	require.ErrorIs(t, env.svc.SendCommTemplate(ctx, scopeB, tplEmail.ID, "cliente@exemplo.com", nil), ops.ErrNotFound)
	require.Len(t, env.email.sent, 1)
}
