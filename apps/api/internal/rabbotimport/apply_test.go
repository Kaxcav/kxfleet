package rabbotimport_test

import (
	"context"
	"os"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/rabbotimport"
	"kxfleet/api/internal/rabbotimport/rbtest"
)

func load(t *testing.T, file string) []rabbotimport.Result {
	t.Helper()
	raw, err := os.ReadFile("testdata/" + file)
	require.NoError(t, err)
	res, err := rabbotimport.Convert(raw)
	require.NoError(t, err)
	return res
}

func count(t *testing.T, c *pgx.Conn, q string, args ...any) int {
	t.Helper()
	var n int
	require.NoError(t, c.QueryRow(context.Background(), q, args...).Scan(&n))
	return n
}

func TestApplyFluxoCompleto(t *testing.T) {
	env := rbtest.New(t)
	ctx := context.Background()
	res := load(t, "all_types.json")
	require.Len(t, res, 1)
	r := res[0]
	require.NotEmpty(t, r.VehicleFields)
	fieldTypes := map[string]string{}
	for _, f := range r.VehicleFields {
		require.NotEqual(t, "odometer_km", f.Code, "odometer_km não vira campo customizado")
		fieldTypes[f.Code] = f.FieldType
	}
	require.Equal(t, "NUMERIC", fieldTypes["horimetro_atual"])
	require.Equal(t, "SINGLE_CHOICE", fieldTypes["condicao_pneu"])

	// dry-run: não grava nada
	sums, err := rabbotimport.Apply(ctx, env.Admin, "tenant-a", res, rabbotimport.ApplyOptions{DryRun: true})
	require.NoError(t, err)
	require.NoError(t, sums[0].Err)
	require.Equal(t, rabbotimport.OutcomeCreated, sums[0].Outcome)
	require.Equal(t, 0, count(t, env.Admin, `select count(*) from checklist_templates`))
	require.Equal(t, 0, count(t, env.Admin, `select count(*) from custom_field_defs`))
	require.Equal(t, 0, count(t, env.Admin, `select count(*) from nc_categories`))

	// carga real
	sums, err = rabbotimport.Apply(ctx, env.Admin, env.TenantA.String(), res, rabbotimport.ApplyOptions{})
	require.NoError(t, err)
	require.NoError(t, sums[0].Err)
	require.Equal(t, rabbotimport.OutcomeCreated, sums[0].Outcome)
	require.Equal(t, 1, sums[0].Version)
	require.Len(t, sums[0].FieldsCreated, len(r.VehicleFields))
	require.Len(t, sums[0].CategoriesCreated, len(r.NCCategories))
	require.Equal(t, 1, count(t, env.Admin, `select count(*) from checklist_templates where tenant_id=$1 and kind='custom' and current_version=0`, env.TenantA))
	require.Equal(t, 1, count(t, env.Admin, `select count(*) from checklist_template_versions where status='draft' and version=1`))
	require.Equal(t, len(r.VehicleFields), count(t, env.Admin, `select count(*) from custom_field_defs where tenant_id=$1 and entity='vehicle'`, env.TenantA))
	require.Equal(t, len(r.NCCategories), count(t, env.Admin, `select count(*) from nc_categories where tenant_id=$1`, env.TenantA))
	var label, ftype string
	var opts []string
	require.NoError(t, env.Admin.QueryRow(ctx, `select label, field_type, options from custom_field_defs where code='condicao_pneu'`).Scan(&label, &ftype, &opts))
	require.Equal(t, "condicao_pneu", label) // rótulo = updateCustomFieldId original
	require.Equal(t, "SINGLE_CHOICE", ftype)
	require.NotEmpty(t, opts)

	// reexecutar: pula, sem duplicar
	sums, err = rabbotimport.Apply(ctx, env.Admin, "tenant-a", res, rabbotimport.ApplyOptions{})
	require.NoError(t, err)
	require.Equal(t, rabbotimport.OutcomeSkipped, sums[0].Outcome)
	require.Empty(t, sums[0].FieldsCreated)
	require.Equal(t, 1, count(t, env.Admin, `select count(*) from checklist_templates`))
	require.Equal(t, 1, count(t, env.Admin, `select count(*) from checklist_template_versions`))

	// formulário alterado com draft existente: substitui o draft (mesma versão)
	changed := load(t, "all_types.json")
	changed[0].Schema.Sections[0].Label = "Outro rótulo"
	sums, err = rabbotimport.Apply(ctx, env.Admin, "tenant-a", changed, rabbotimport.ApplyOptions{})
	require.NoError(t, err)
	require.Equal(t, rabbotimport.OutcomeUpdated, sums[0].Outcome)
	require.Equal(t, 1, sums[0].Version)
	require.Equal(t, 1, count(t, env.Admin, `select count(*) from checklist_template_versions`))

	// publicar o draft
	sums, err = rabbotimport.Apply(ctx, env.Admin, "tenant-a", changed, rabbotimport.ApplyOptions{Publish: true})
	require.NoError(t, err)
	require.NoError(t, sums[0].Err)
	require.True(t, sums[0].Published)
	require.Equal(t, 1, count(t, env.Admin, `select count(*) from checklist_template_versions where status='published' and version=1 and published_at is not null`))
	require.Equal(t, 1, count(t, env.Admin, `select count(*) from checklist_templates where current_version=1`))

	// reexecutar igual com -publish: pula
	sums, _ = rabbotimport.Apply(ctx, env.Admin, "tenant-a", changed, rabbotimport.ApplyOptions{Publish: true})
	require.Equal(t, rabbotimport.OutcomeSkipped, sums[0].Outcome)

	// alterar de novo (sem draft): nova versão 2 em rascunho; com Publish supersede a 1
	changed2 := load(t, "all_types.json")
	changed2[0].Schema.Sections[0].Label = "Terceiro rótulo"
	sums, _ = rabbotimport.Apply(ctx, env.Admin, "tenant-a", changed2, rabbotimport.ApplyOptions{})
	require.Equal(t, rabbotimport.OutcomeUpdated, sums[0].Outcome)
	require.Equal(t, 2, sums[0].Version)
	require.Equal(t, 1, count(t, env.Admin, `select count(*) from checklist_template_versions where status='draft' and version=2`))
	require.Equal(t, 1, count(t, env.Admin, `select count(*) from checklist_templates where current_version=1`))
	sums, _ = rabbotimport.Apply(ctx, env.Admin, "tenant-a", changed2, rabbotimport.ApplyOptions{Publish: true})
	require.NoError(t, sums[0].Err)
	require.Equal(t, 2, sums[0].Version)
	require.Equal(t, 1, count(t, env.Admin, `select count(*) from checklist_template_versions where status='published' and version=2`))
	require.Equal(t, 1, count(t, env.Admin, `select count(*) from checklist_template_versions where status='superseded' and version=1 and superseded_at is not null`))
	require.Equal(t, 1, count(t, env.Admin, `select count(*) from checklist_templates where current_version=2`))
	require.Equal(t, 1, count(t, env.Admin, `select count(*) from checklist_templates`))

	// isolamento: o tenant B não recebeu nada e, sob RLS do tenant B, não vê o do A
	require.Equal(t, 0, count(t, env.Admin, `select count(*) from checklist_templates where tenant_id=$1`, env.TenantB))
	require.Equal(t, 0, count(t, env.Admin, `select count(*) from custom_field_defs where tenant_id=$1`, env.TenantB))
	require.Equal(t, 0, count(t, env.Admin, `select count(*) from nc_categories where tenant_id=$1`, env.TenantB))
	api, err := pgx.Connect(ctx, env.APIURL(t))
	require.NoError(t, err)
	defer api.Close(ctx)
	for _, tc := range []struct {
		tenant uuid.UUID
		want   int
	}{{env.TenantB, 0}, {env.TenantA, 1}} {
		tx, err := api.Begin(ctx)
		require.NoError(t, err)
		_, err = tx.Exec(ctx, `select set_config('app.tenant_id', $1, true)`, tc.tenant.String())
		require.NoError(t, err)
		var n int
		require.NoError(t, tx.QueryRow(ctx, `select count(*) from checklist_templates`).Scan(&n))
		require.Equal(t, tc.want, n)
		_ = tx.Rollback(ctx)
	}

	// auditoria da carga
	require.Equal(t, 1, count(t, env.Admin, `select count(*) from audit_log where action='catalog.template_import' and tenant_id=$1 and diff->>'published'='true' and (diff->>'version')::int=2`, env.TenantA))
}

func TestApplyPublicaNaCriacao(t *testing.T) {
	env := rbtest.New(t)
	ctx := context.Background()
	sums, err := rabbotimport.Apply(ctx, env.Admin, "tenant-a", load(t, "all_types.json"), rabbotimport.ApplyOptions{Publish: true})
	require.NoError(t, err)
	require.NoError(t, sums[0].Err)
	require.Equal(t, rabbotimport.OutcomeCreated, sums[0].Outcome)
	require.True(t, sums[0].Published)
	require.Equal(t, 1, count(t, env.Admin, `select count(*) from checklist_template_versions where status='published'`))
	require.Equal(t, 0, count(t, env.Admin, `select count(*) from checklist_template_versions where status='draft'`))
	require.Equal(t, 1, count(t, env.Admin, `select count(*) from checklist_templates where current_version=1`))
}

func TestApplyTenantInexistente(t *testing.T) {
	env := rbtest.New(t)
	_, err := rabbotimport.Apply(context.Background(), env.Admin, "nao-existe", load(t, "all_types.json"), rabbotimport.ApplyOptions{})
	require.Error(t, err)
	require.Contains(t, err.Error(), "não encontrado")
	_, err = rabbotimport.Apply(context.Background(), env.Admin, uuid.NewString(), load(t, "all_types.json"), rabbotimport.ApplyOptions{})
	require.Error(t, err)
	require.Equal(t, 0, count(t, env.Admin, `select count(*) from checklist_templates`))
}

func TestApplyFalhaIsolada(t *testing.T) {
	env := rbtest.New(t)
	ctx := context.Background()
	res := load(t, "all_types.json")
	bad := load(t, "all_types.json")[0]
	bad.TemplateName = "Quebrado"
	items := bad.Schema.Sections[0].Items
	items[0].Code = items[1].Code // código duplicado
	sums, err := rabbotimport.Apply(ctx, env.Admin, "tenant-a", []rabbotimport.Result{bad, res[0]}, rabbotimport.ApplyOptions{})
	require.NoError(t, err)
	require.Equal(t, rabbotimport.OutcomeFailed, sums[0].Outcome)
	require.Error(t, sums[0].Err)
	require.Equal(t, rabbotimport.OutcomeCreated, sums[1].Outcome)
	require.Equal(t, 1, count(t, env.Admin, `select count(*) from checklist_templates`))
}

func TestApplyNomeRepetidoNaoQuebra(t *testing.T) {
	env := rbtest.New(t)
	ctx := context.Background()
	a := load(t, "all_types.json")[0]
	b := load(t, "all_types.json")[0]
	id := "outro-id"
	st := *b.Schema.Settings
	st.SourceFormId = &id
	b.Schema.Settings = &st
	sums, err := rabbotimport.Apply(ctx, env.Admin, "tenant-a", []rabbotimport.Result{a, b}, rabbotimport.ApplyOptions{})
	require.NoError(t, err)
	require.Equal(t, rabbotimport.OutcomeCreated, sums[0].Outcome)
	require.Equal(t, rabbotimport.OutcomeCreated, sums[1].Outcome)
	require.Equal(t, 2, count(t, env.Admin, `select count(*) from checklist_templates where name=$1`, a.TemplateName))
}

func TestApplyCampoExistenteNaoAlterado(t *testing.T) {
	env := rbtest.New(t)
	ctx := context.Background()
	_, err := env.Admin.Exec(ctx, `insert into custom_field_defs (tenant_id, code, label, entity, field_type) values ($1,'horimetro_atual','Meu horímetro','vehicle','DECIMAL')`, env.TenantA)
	require.NoError(t, err)
	sums, err := rabbotimport.Apply(ctx, env.Admin, "tenant-a", load(t, "all_types.json"), rabbotimport.ApplyOptions{})
	require.NoError(t, err)
	require.NoError(t, sums[0].Err)
	require.NotContains(t, sums[0].FieldsCreated, "horimetro_atual")
	var label, ft string
	require.NoError(t, env.Admin.QueryRow(ctx, `select label, field_type from custom_field_defs where code='horimetro_atual'`).Scan(&label, &ft))
	require.Equal(t, "Meu horímetro", label)
	require.Equal(t, "DECIMAL", ft)
}

func TestApplyCampoDeOutraEntidadeFalha(t *testing.T) {
	env := rbtest.New(t)
	ctx := context.Background()
	_, err := env.Admin.Exec(ctx, `insert into custom_field_defs (tenant_id, code, label, entity, field_type) values ($1,'horimetro_atual','H','driver','TEXT')`, env.TenantA)
	require.NoError(t, err)
	sums, err := rabbotimport.Apply(ctx, env.Admin, "tenant-a", load(t, "all_types.json"), rabbotimport.ApplyOptions{})
	require.NoError(t, err)
	require.Equal(t, rabbotimport.OutcomeFailed, sums[0].Outcome)
	require.Contains(t, sums[0].Err.Error(), "entidade")
	require.Equal(t, 0, count(t, env.Admin, `select count(*) from checklist_templates`))
}

// Formulário carregado e publicado com o schema ANTIGO (sem presentation,
// require_final_signature e media_min) é "diferente" na recarga com o
// conversor novo: vira a versão 2 em rascunho (onda 3 §F) e a 1 segue publicada.
func TestApplyRecargaComSchemaAntigoGeraNovaVersao(t *testing.T) {
	env := rbtest.New(t)
	ctx := context.Background()

	old := load(t, "all_types.json")
	old[0].Schema.Settings.Presentation = nil
	old[0].Schema.Settings.RequireFinalSignature = nil
	for si := range old[0].Schema.Sections {
		for ii := range old[0].Schema.Sections[si].Items {
			if cfg := old[0].Schema.Sections[si].Items[ii].Config; cfg != nil {
				cfg.MediaMin = nil
			}
		}
	}
	sums, err := rabbotimport.Apply(ctx, env.Admin, env.TenantA.String(), old, rabbotimport.ApplyOptions{Publish: true})
	require.NoError(t, err)
	require.NoError(t, sums[0].Err)
	require.True(t, sums[0].Published)

	cur := load(t, "all_types.json")
	sums, err = rabbotimport.Apply(ctx, env.Admin, env.TenantA.String(), cur, rabbotimport.ApplyOptions{})
	require.NoError(t, err)
	require.NoError(t, sums[0].Err)
	require.Equal(t, rabbotimport.OutcomeUpdated, sums[0].Outcome)
	require.Equal(t, 2, sums[0].Version)
	require.Equal(t, 1, count(t, env.Admin, `select count(*) from checklist_template_versions where status='published' and version=1`))
	require.Equal(t, 1, count(t, env.Admin, `select count(*) from checklist_template_versions where status='draft' and version=2
		and schema->'settings'->>'presentation' = 'one_per_screen'
		and schema->'settings'->>'require_final_signature' = 'false'`))

	// recarregar de novo o mesmo schema novo: pula
	sums, err = rabbotimport.Apply(ctx, env.Admin, env.TenantA.String(), cur, rabbotimport.ApplyOptions{})
	require.NoError(t, err)
	require.Equal(t, rabbotimport.OutcomeSkipped, sums[0].Outcome)
}
