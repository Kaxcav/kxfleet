package ops_test

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
)

func TestOrgStructureAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	var partnerID, tenantA, tenantB, unitA uuid.UUID
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into partners (slug, name) values ('partner-org', 'Parceiro Org') returning id`).Scan(&partnerID))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-org-a', 'Tenant Org A') returning id`, partnerID).Scan(&tenantA))
	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into tenants (partner_id, slug, name) values ($1, 'tenant-org-b', 'Tenant Org B') returning id`, partnerID).Scan(&tenantB))

	require.NoError(t, env.pools.Worker.QueryRow(ctx,
		`insert into units (tenant_id, code, name) values ($1, 'UND-ORG', 'Unidade Org') returning id`, tenantA).Scan(&unitA))

	scopeA := kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID}
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}

	c1, err := env.svc.CreateCompany(ctx, scopeA, ops.Company{
		Name:      "Matriz Transportes",
		TradeName: "Matriz",
		CNPJ:      "11.222.333/0001-44",
	})
	require.NoError(t, err)
	require.NotEmpty(t, c1.ID)
	require.Equal(t, "Matriz Transportes", c1.Name)
	require.Equal(t, "Matriz", c1.TradeName)
	require.Equal(t, "11.222.333/0001-44", c1.CNPJ)

	_, err = env.svc.CreateCompany(ctx, scopeA, ops.Company{
		Name: "",
	})
	require.Error(t, err)

	c2, err := env.svc.CreateCompany(ctx, scopeA, ops.Company{
		Name: "Filial Norte",
		CNPJ: "",
	})
	require.NoError(t, err)
	require.NotEmpty(t, c2.ID)

	c3, err := env.svc.CreateCompany(ctx, scopeA, ops.Company{
		Name: "Filial Sul",
		CNPJ: "",
	})
	require.NoError(t, err)
	require.NotEmpty(t, c3.ID)

	d1, err := env.svc.CreateDepartment(ctx, scopeA, ops.Department{
		CompanyID:             c1.ID,
		Code:                  "OPS",
		Name:                  "Operações",
		ManagerName:           "Ana",
		EntraGroupName:        "GRP-OPS",
		CanRevealConfidential: true,
	})
	require.NoError(t, err)
	require.NotEmpty(t, d1.ID)
	require.Equal(t, c1.ID, d1.CompanyID)
	require.Equal(t, "Matriz Transportes", d1.CompanyName)
	require.Equal(t, "OPS", d1.Code)
	require.Equal(t, "Operações", d1.Name)
	require.Equal(t, "Ana", d1.ManagerName)
	require.Equal(t, "GRP-OPS", d1.EntraGroupName)
	require.True(t, d1.CanRevealConfidential)

	_, err = env.svc.CreateDepartment(ctx, scopeA, ops.Department{
		Code: "",
		Name: "Operações",
	})
	require.Error(t, err)

	_, err = env.svc.CreateDepartment(ctx, scopeA, ops.Department{
		Code: "VND",
		Name: "",
	})
	require.Error(t, err)

	s1, err := env.svc.CreateSector(ctx, scopeA, ops.Sector{
		DepartmentID:   d1.ID,
		UnitID:         unitA.String(),
		Code:           "PAT",
		Name:           "Pátio",
		SupervisorName: "Bruno",
		SLAMinutes:     20,
	})
	require.NoError(t, err)
	require.NotEmpty(t, s1.ID)
	require.Equal(t, d1.ID, s1.DepartmentID)
	require.Equal(t, "Operações", s1.DepartmentName)
	require.Equal(t, unitA.String(), s1.UnitID)
	require.Equal(t, "Unidade Org", s1.UnitName)
	require.Equal(t, "PAT", s1.Code)
	require.Equal(t, "Pátio", s1.Name)
	require.Equal(t, "Bruno", s1.SupervisorName)
	require.Equal(t, 20, s1.SLAMinutes)

	s2, err := env.svc.CreateSector(ctx, scopeA, ops.Sector{
		DepartmentID: d1.ID,
		UnitID:       unitA.String(),
		Code:         "LOG",
		Name:         "Logística",
		SLAMinutes:   -10,
	})
	require.NoError(t, err)
	require.NotEmpty(t, s2.ID)
	require.Equal(t, 0, s2.SLAMinutes)

	_, err = env.svc.CreateSector(ctx, scopeA, ops.Sector{
		Code: "",
		Name: "Oficina",
	})
	require.Error(t, err)

	companies, err := env.svc.ListCompanies(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, companies, 3)

	departments, err := env.svc.ListDepartments(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, departments, 1)

	sectors, err := env.svc.ListSectors(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, sectors, 2)

	companiesB, err := env.svc.ListCompanies(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, companiesB)

	departmentsB, err := env.svc.ListDepartments(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, departmentsB)

	sectorsB, err := env.svc.ListSectors(ctx, scopeB)
	require.NoError(t, err)
	require.Empty(t, sectorsB)
}
