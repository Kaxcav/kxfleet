package identity

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestMapGroupsToRoles(t *testing.T) {
	groupRoleMap := map[string]SSORoleMapping{
		"grp-admin":       {Role: "tenant_admin"},
		"grp-manager-1":   {Role: "manager"},
		"grp-inspector":   {Role: "inspector"},
		"grp-driver":      {Role: "driver"},
		"grp-viewer":      {Role: "viewer"},
		"grp-partner":     {Role: "partner_admin"},
		"grp-invalid":     {Role: "super_admin"},
		"grp-manager-2":   {Role: "manager"},
		"grp-spaces-role": {Role: "  viewer  "},
	}

	t.Run("grupos mapeados", func(t *testing.T) {
		groups := []string{"grp-manager-1", "grp-driver", "grp-admin"}
		roles := mapGroupsToRoles(groups, groupRoleMap)
		require.Equal(t, []string{"manager", "driver", "tenant_admin"}, roles)
	})

	t.Run("grupo desconhecido ignorado", func(t *testing.T) {
		groups := []string{"grp-unknown-1", "grp-viewer", "grp-unknown-2"}
		roles := mapGroupsToRoles(groups, groupRoleMap)
		require.Equal(t, []string{"viewer"}, roles)
	})

	t.Run("papel invalido e partner_admin ignorados", func(t *testing.T) {
		groups := []string{"grp-partner", "grp-invalid", "grp-inspector"}
		roles := mapGroupsToRoles(groups, groupRoleMap)
		require.Equal(t, []string{"inspector"}, roles)
	})

	t.Run("dedup e ordem estavel", func(t *testing.T) {
		// grp-manager-1 e grp-manager-2 mapeiam para "manager"; repete grp-manager-1
		groups := []string{"grp-manager-1", "grp-manager-2", "grp-manager-1", "grp-driver", "grp-spaces-role"}
		roles := mapGroupsToRoles(groups, groupRoleMap)
		require.Equal(t, []string{"manager", "driver", "viewer"}, roles)
	})

	t.Run("vazio para slice vazio", func(t *testing.T) {
		require.Equal(t, []string{}, mapGroupsToRoles(nil, groupRoleMap))
		require.Equal(t, []string{}, mapGroupsToRoles([]string{}, groupRoleMap))
		require.Equal(t, []string{}, mapGroupsToRoles([]string{"grp-unknown"}, groupRoleMap))
		require.Equal(t, []string{}, mapGroupsToRoles([]string{"grp-manager-1"}, nil))
		require.Equal(t, []string{}, mapGroupsToRoles([]string{"grp-manager-1"}, map[string]SSORoleMapping{}))
		require.Equal(t, []string{}, mapGroupsToRoles([]string{"grp-partner"}, groupRoleMap))
	})
}

func TestEmailDomainAllowed(t *testing.T) {
	allowed := []string{"transnorte.com.br", "kxfleet.com"}

	t.Run("dominio permitido", func(t *testing.T) {
		require.True(t, emailDomainAllowed("user@transnorte.com.br", allowed))
		require.True(t, emailDomainAllowed("admin@kxfleet.com", allowed))
	})

	t.Run("dominio negado", func(t *testing.T) {
		require.False(t, emailDomainAllowed("user@outradominio.com", allowed))
		require.False(t, emailDomainAllowed("user@gmail.com", allowed))
	})

	t.Run("vazio", func(t *testing.T) {
		require.False(t, emailDomainAllowed("", allowed))
		require.False(t, emailDomainAllowed("user@transnorte.com.br", nil))
		require.False(t, emailDomainAllowed("user@transnorte.com.br", []string{}))
		require.False(t, emailDomainAllowed("", []string{}))
	})

	t.Run("case-insensitive", func(t *testing.T) {
		require.True(t, emailDomainAllowed("USER@TRANSNORTE.COM.BR", allowed))
		require.True(t, emailDomainAllowed("user@TransNorte.Com.Br", allowed))
		mixedAllowed := []string{"TransNorte.COM.br"}
		require.True(t, emailDomainAllowed("user@transnorte.com.br", mixedAllowed))
	})

	t.Run("sem arroba ou arroba invalida", func(t *testing.T) {
		require.False(t, emailDomainAllowed("usertransnorte.com.br", allowed))
		require.False(t, emailDomainAllowed("user@", allowed))
	})
}

func TestNormalizeAndExtractEntraGroups(t *testing.T) {
	require.Equal(t, []string{}, normalizeSSOGroups(nil))
	require.Equal(t, []string{}, normalizeSSOGroups([]string{"  ", ""}))
	require.Equal(t, []string{"grp-lgpd", "grp-frota"},
		normalizeSSOGroups([]string{"  GRP-LGPD ", "grp-lgpd", "GRP-FROTA", ""}))

	require.Equal(t, []string{}, extractEntraGroups(nil))
	require.Equal(t, []string{}, extractEntraGroups([]byte(`{}`)))
	require.Equal(t, []string{}, extractEntraGroups([]byte(`invalido`)))
	require.Equal(t, []string{"grp-lgpd", "auditoria"},
		extractEntraGroups([]byte(`{"entra_oid":"123","entra_groups":[" GRP-LGPD ","Auditoria","grp-lgpd"]}`)))
}
