package ops_test

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	kxdb "kxfleet/api/internal/platform/db"
)

// Aceitação dos campos customizados (migration 0017): leitura escopada por RLS
// via ListCustomFields. Reusa o harness testcontainers de maintenance_acceptance_test.go.
func TestCustomFieldsAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	var partnerID, tenantA uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-cf', 'Parceiro CF') returning id`).Scan(&partnerID))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-cf-a', 'Tenant CF A') returning id`, partnerID).Scan(&tenantA))

	_, err := env.pools.Worker.Exec(ctx,
		`insert into custom_field_defs (tenant_id, code, label, entity, group_name, field_type, required, options, auto_updated_by_question)
		 values ($1, 'horimetro_motor', 'Horímetro do Motor (h)', 'vehicle', 'Telemetria', 'NUMERIC', true, '{}', 'horimetro_atual'),
		        ($1, 'fabricante_quinta_roda', 'Fabricante da Quinta Roda', 'vehicle', 'Acoplamento', 'SINGLE_CHOICE', false, $2, '')`,
		tenantA, []string{"Jost", "Fontaine", "Maxion"})
	require.NoError(t, err)

	scopeA := kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID}

	fields, err := env.svc.ListCustomFields(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, fields, 2)

	byCode := map[string]struct {
		required bool
		options  []string
		fieldTy  string
	}{}
	for _, f := range fields {
		byCode[f.Code] = struct {
			required bool
			options  []string
			fieldTy  string
		}{f.Required, f.Options, f.FieldType}
	}
	require.True(t, byCode["horimetro_motor"].required)
	require.Equal(t, "NUMERIC", byCode["horimetro_motor"].fieldTy)
	require.Empty(t, byCode["horimetro_motor"].options)
	require.Equal(t, []string{"Jost", "Fontaine", "Maxion"}, byCode["fabricante_quinta_roda"].options)

	// Isolamento RLS: tenant B não enxerga os campos do tenant A.
	var tenantB uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-cf-b', 'Tenant CF B') returning id`, partnerID).Scan(&tenantB))
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}

	fieldsB, err := env.svc.ListCustomFields(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, fieldsB, "tenant B deve ter campos customizados vazios")
}
