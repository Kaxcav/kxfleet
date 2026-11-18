package checklist

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"

	genapi "kxfleet/api/internal/gen/api"
)

// TestReachable lê os casos compartilhados com o app mobile (TS) e exige o
// `expect` de cada um — o servidor e o app têm que andar o mesmo caminho.
func TestReachable(t *testing.T) {
	path := filepath.Join("..", "..", "..", "..", "packages", "contracts", "fixtures", "reachable-cases.json")
	raw, err := os.ReadFile(path)
	require.NoError(t, err)

	var fixture struct {
		Schemas map[string]genapi.TemplateSchema `json:"schemas"`
		Cases   []struct {
			Name    string              `json:"name"`
			Schema  string              `json:"schema"`
			Answers map[string][]string `json:"answers"`
			Expect  []string            `json:"expect"`
		} `json:"cases"`
	}
	require.NoError(t, json.Unmarshal(raw, &fixture))
	require.NotEmpty(t, fixture.Cases)

	for _, c := range fixture.Cases {
		t.Run(c.Name, func(t *testing.T) {
			schema, ok := fixture.Schemas[c.Schema]
			require.True(t, ok, "schema %q ausente no arquivo de casos", c.Schema)
			require.Equal(t, c.Expect, Reachable(schema, c.Answers))
		})
	}
}
