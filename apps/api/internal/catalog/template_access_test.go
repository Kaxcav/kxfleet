package catalog

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/httpx"
)

func TestNormalizeTemplateAccess(t *testing.T) {
	a, b := uuid.New(), uuid.New()

	mode, ids, err := normalizeTemplateAccess("selected_templates", []uuid.UUID{a, b, a})
	require.NoError(t, err)
	require.Equal(t, "selected_templates", mode)
	require.Equal(t, []uuid.UUID{a, b}, ids, "repetidos saem, ordem preservada")

	// fora de selected_templates a lista é descartada (gravada vazia, nunca nil)
	for _, m := range []string{"all_templates", "no_templates"} {
		mode, ids, err = normalizeTemplateAccess(m, []uuid.UUID{a})
		require.NoError(t, err)
		require.Equal(t, m, mode)
		require.NotNil(t, ids)
		require.Empty(t, ids)
	}

	_, _, err = normalizeTemplateAccess("tudo", nil)
	var ve *ValidationError
	require.ErrorAs(t, err, &ve)
	require.Contains(t, err.Error(), "mode")
}

func TestTemplateVisible(t *testing.T) {
	a, b := uuid.New(), uuid.New()
	require.True(t, templateVisible(nil, a), "sem registro vê tudo")
	require.True(t, templateVisible(&dbgen.UserTemplateAccess{Mode: "all_templates"}, a))
	require.False(t, templateVisible(&dbgen.UserTemplateAccess{Mode: "no_templates"}, a))
	sel := &dbgen.UserTemplateAccess{Mode: "selected_templates", TemplateIds: []uuid.UUID{a}}
	require.True(t, templateVisible(sel, a))
	require.False(t, templateVisible(sel, b))
	require.False(t, templateVisible(&dbgen.UserTemplateAccess{Mode: "selected_templates"}, a))
}

func TestAccessRestricted(t *testing.T) {
	tenant := uuid.New()
	p := func(roles ...string) httpx.Principal {
		pr := httpx.Principal{ActiveTenantID: tenant}
		for _, r := range roles {
			pr.Memberships = append(pr.Memberships, dbgen.Membership{ScopeType: "tenant", ScopeID: tenant, TenantID: &tenant, Role: r})
		}
		return pr
	}
	require.True(t, accessRestricted(p("inspector")))
	require.True(t, accessRestricted(p("driver")))
	require.False(t, accessRestricted(p("tenant_admin")))
	require.False(t, accessRestricted(p("manager")))
	require.False(t, accessRestricted(p("inspector", "manager")), "papel administrativo prevalece")
	require.False(t, accessRestricted(p("viewer")))
	pa := httpx.Principal{ActiveTenantID: tenant, Memberships: []dbgen.Membership{
		{ScopeType: "partner", ScopeID: uuid.New(), Role: string(genapi.MembershipRolePartnerAdmin)}}}
	require.False(t, accessRestricted(pa))
}

// A ingestão não pode consultar o acesso a formulários: o app pode ter
// iniciado o checklist antes da mudança e nenhum checklist é perdido. Guarda
// estática (o pacote checklist tem o próprio harness e não foi tocado).
func TestIngestaoIgnoraAcessoAFormularios(t *testing.T) {
	files, err := filepath.Glob(filepath.Join("..", "checklist", "*.go"))
	require.NoError(t, err)
	require.NotEmpty(t, files)
	for _, f := range files {
		if strings.HasSuffix(f, "_test.go") {
			continue
		}
		b, err := os.ReadFile(f)
		require.NoError(t, err)
		s := strings.ToLower(string(b))
		require.NotContains(t, s, "user_template_access", f)
		require.NotContains(t, s, "usertemplateaccess", f)
	}
}
