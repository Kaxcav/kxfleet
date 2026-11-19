package ops_test

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
)

func TestDistributorsAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	var partnerID, tenantA, tenantB uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-dist', 'Parceiro Distribuidores') returning id`).Scan(&partnerID))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-dist-a', 'Tenant Dist A') returning id`, partnerID).Scan(&tenantA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-dist-b', 'Tenant Dist B') returning id`, partnerID).Scan(&tenantB))

	scopeA := kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID}
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}

	created, err := env.svc.CreateDistributor(ctx, scopeA, ops.Distributor{
		Name:       "Distribuidora Kaxcav",
		CNPJ:       "11222333000181", // dígitos verificadores válidos (o cadastro agora confere)
		Categories: []string{"Freios", "Motor"},
		LeadDays:   2,
		OnTimePct:  97.5,
		Rating:     4.8,
	})
	require.NoError(t, err)
	require.NotEmpty(t, created.ID)
	require.Equal(t, "Distribuidora Kaxcav", created.Name)
	require.Equal(t, []string{"Freios", "Motor"}, created.Categories)
	require.Equal(t, 2, created.LeadDays)
	require.InDelta(t, 97.5, created.OnTimePct, 0.001)
	require.InDelta(t, 4.8, created.Rating, 0.001)

	listA, err := env.svc.ListDistributors(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, listA, 1)
	require.Equal(t, "Distribuidora Kaxcav", listA[0].Name)
	require.Equal(t, []string{"Freios", "Motor"}, listA[0].Categories)
	require.InDelta(t, 97.5, listA[0].OnTimePct, 0.001)

	// Validação: CreateDistributor com Name vazio retorna erro.
	_, err = env.svc.CreateDistributor(ctx, scopeA, ops.Distributor{
		Name: "",
		CNPJ: "22.222.222/2222-22",
	})
	require.Error(t, err)

	// Isolamento RLS: ListDistributors(scopeB) vazio.
	listB, err := env.svc.ListDistributors(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, listB, "tenant B deve ter distribuidores vazios")
}
