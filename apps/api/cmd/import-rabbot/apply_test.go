package main

import (
	"bytes"
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/rabbotimport/rbtest"
)

const allTypes = "../../internal/rabbotimport/testdata/all_types.json"

func TestCLIApplyErros(t *testing.T) {
	var so, se bytes.Buffer
	require.Equal(t, 2, run([]string{"-in", allTypes, "-apply"}, &so, &se))
	require.Contains(t, se.String(), "-apply exige -tenant")

	se.Reset()
	require.Equal(t, 2, run([]string{"-in", allTypes, "-out", t.TempDir(), "-publish"}, &so, &se))
	require.Contains(t, se.String(), "só valem com -apply")

	se.Reset()
	t.Setenv("DATABASE_URL_MIGRATE", "")
	require.Equal(t, 1, run([]string{"-in", allTypes, "-apply", "-tenant", "x"}, &so, &se))
	require.Contains(t, se.String(), "DATABASE_URL_MIGRATE")
}

func TestCLIApplyFluxo(t *testing.T) {
	env := rbtest.New(t)
	t.Setenv("DATABASE_URL_MIGRATE", env.AdminURL)
	ctx := context.Background()
	n := func(q string) int {
		var c int
		require.NoError(t, env.Admin.QueryRow(ctx, q).Scan(&c))
		return c
	}

	// tenant inexistente
	var so, se bytes.Buffer
	require.Equal(t, 1, run([]string{"-in", allTypes, "-apply", "-tenant", "nao-existe"}, &so, &se))
	require.Contains(t, se.String(), "não encontrado")

	// dry-run
	so.Reset()
	se.Reset()
	require.Equal(t, 0, run([]string{"-in", allTypes, "-apply", "-tenant", "tenant-a", "-dry-run"}, &so, &se), se.String())
	require.Contains(t, so.String(), "DRY-RUN")
	require.Contains(t, so.String(), "criados: 1")
	require.Equal(t, 0, n(`select count(*) from checklist_templates`))

	// carga + publicação, sem -out
	so.Reset()
	require.Equal(t, 0, run([]string{"-in", allTypes, "-apply", "-tenant", env.TenantA.String(), "-publish"}, &so, &se), se.String())
	require.Contains(t, so.String(), "criados: 1, atualizados: 0, pulados: 0, falhas: 0")
	require.Equal(t, 1, n(`select count(*) from checklist_template_versions where status='published'`))
	require.Equal(t, 1, n(`select count(*) from checklist_templates where current_version=1`))

	// reexecução: pulado
	so.Reset()
	require.Equal(t, 0, run([]string{"-in", allTypes, "-apply", "-tenant", "tenant-a", "-publish"}, &so, &se), se.String())
	require.Contains(t, so.String(), "pulados: 1")
	require.Equal(t, 1, n(`select count(*) from checklist_templates`))
}
