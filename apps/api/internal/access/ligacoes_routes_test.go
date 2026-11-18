package access_test

import (
	"testing"

	"github.com/stretchr/testify/require"

	"kxfleet/api/internal/access"
)

// Ligações, item 5: o GET do quadro continua núcleo (a Visão histórica lê), mas qualquer outra
// leitura sob /ops/boards é da Gestão diária, e as escritas do quadro também.
func TestLigacaoQuadroLeituraTemRegraExcetoAListagem(t *testing.T) {
	require.True(t, access.RuleForPath("GET", "/ops/boards").IsZero(), "GET /ops/boards é núcleo")
	for _, p := range []string{"/ops/boards/stages", "/ops/boards/labels", "/ops/boards/members", "/ops/boards/gestao-diaria/cards/os:1", "/ops/boards/settings"} {
		require.Equal(t, []string{access.KeyGestaoDiaria}, access.RuleForPath("GET", p).All, p)
	}
	for _, m := range []string{"POST", "PATCH", "PUT", "DELETE"} {
		require.Equal(t, []string{access.KeyGestaoDiaria}, access.RuleForPath(m, "/ops/boards/stages/abc").All, m)
	}
}
