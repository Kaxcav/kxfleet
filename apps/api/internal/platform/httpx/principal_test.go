package httpx

import (
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
)

func TestPrincipalCanRevealConfidential(t *testing.T) {
	tenantA := uuid.New()
	tenantB := uuid.New()
	partnerID := uuid.New()

	t.Run("tenant_admin sempre pode revelar na empresa ativa", func(t *testing.T) {
		p := Principal{
			ActiveTenantID: tenantA,
			Memberships: []dbgen.Membership{
				{ScopeType: "tenant", ScopeID: tenantA, TenantID: &tenantA, Role: string(genapi.MembershipRoleTenantAdmin)},
			},
		}
		require.True(t, p.CanRevealConfidential())
	})

	t.Run("partner_admin sempre pode revelar", func(t *testing.T) {
		p := Principal{
			ActiveTenantID: tenantA,
			PartnerID:      partnerID,
			Memberships: []dbgen.Membership{
				{ScopeType: "partner", ScopeID: partnerID, Role: string(genapi.MembershipRolePartnerAdmin)},
			},
		}
		require.True(t, p.CanRevealConfidential())
	})

	t.Run("gestor ou consulta sem a permissão na empresa ativa não pode revelar", func(t *testing.T) {
		for _, role := range []genapi.MembershipRole{genapi.MembershipRoleManager, genapi.MembershipRoleViewer} {
			p := Principal{
				ActiveTenantID:     tenantA,
				RevealConfidential: false,
				Memberships: []dbgen.Membership{
					{ScopeType: "tenant", ScopeID: tenantA, TenantID: &tenantA, Role: string(role)},
				},
			}
			require.False(t, p.CanRevealConfidential())
		}
	})

	t.Run("gestor ou consulta com a permissão na empresa ativa pode revelar", func(t *testing.T) {
		for _, role := range []genapi.MembershipRole{genapi.MembershipRoleManager, genapi.MembershipRoleViewer} {
			p := Principal{
				ActiveTenantID:     tenantA,
				RevealConfidential: true,
				Memberships: []dbgen.Membership{
					{ScopeType: "tenant", ScopeID: tenantA, TenantID: &tenantA, Role: string(role)},
				},
			}
			require.True(t, p.CanRevealConfidential())
		}
	})

	t.Run("admin de outra empresa sem permissão na empresa ativa não revela", func(t *testing.T) {
		p := Principal{
			ActiveTenantID:     tenantB,
			RevealConfidential: false,
			Memberships: []dbgen.Membership{
				{ScopeType: "tenant", ScopeID: tenantA, TenantID: &tenantA, Role: string(genapi.MembershipRoleTenantAdmin)},
				{ScopeType: "tenant", ScopeID: tenantB, TenantID: &tenantB, Role: string(genapi.MembershipRoleManager)},
			},
		}
		require.False(t, p.CanRevealConfidential())
	})
}
