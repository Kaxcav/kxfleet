package metrics

import (
	"testing"

	"github.com/stretchr/testify/require"
)

// TestComputeHealth — fórmula da Parte 8.3 (espelhada em apps/web/src/lib/health.ts).
func TestComputeHealth(t *testing.T) {
	t.Run("100 sem fatores", func(t *testing.T) {
		score, comps := ComputeHealth(HealthInput{
			OpenBySeverity: map[string]int{}, CadenceDays: 1, LastResult: "approved",
		})
		require.Equal(t, 100, score)
		require.Empty(t, comps)
	})

	t.Run("caso do aceite: 1 NC crítica + 1 NC alta = 65", func(t *testing.T) {
		score, comps := ComputeHealth(HealthInput{
			OpenBySeverity: map[string]int{"critical": 1, "high": 1}, CadenceDays: 1,
		})
		require.Equal(t, 65, score)
		require.Equal(t, []HealthComponent{
			{Kind: "nc_open_critical", Label: "1 NC crítica aberta", Delta: -25},
			{Kind: "nc_open_high", Label: "1 NC alta aberta", Delta: -10},
		}, comps)
	})

	t.Run("dias sem checklist: -5/dia acima da cadência com cap -30", func(t *testing.T) {
		score, comps := ComputeHealth(HealthInput{
			OpenBySeverity: map[string]int{}, DaysWithoutChecklist: 10, CadenceDays: 2,
		})
		require.Equal(t, 70, score)
		require.Equal(t, []HealthComponent{
			{Kind: "days_without_checklist", Label: "Sem checklist há 10 dias (cadência: 2)", Delta: -30},
		}, comps)
	})

	t.Run("rejeitado + excesso: clamp em 0", func(t *testing.T) {
		score, _ := ComputeHealth(HealthInput{
			OpenBySeverity:       map[string]int{"critical": 4},
			DaysWithoutChecklist: 5, CadenceDays: 1, LastResult: "rejected",
		})
		require.Equal(t, 0, score)
	})

	t.Run("plural", func(t *testing.T) {
		_, comps := ComputeHealth(HealthInput{
			OpenBySeverity: map[string]int{"medium": 3}, CadenceDays: 1,
		})
		require.Equal(t, "3 NCs médias abertas", comps[0].Label)
	})

	t.Run("cadência zero vira 1", func(t *testing.T) {
		score, comps := ComputeHealth(HealthInput{
			OpenBySeverity: map[string]int{}, DaysWithoutChecklist: 3, CadenceDays: 0,
		})
		require.Equal(t, 90, score) // excesso 2 → -10
		require.Equal(t, "Sem checklist há 3 dias (cadência: 1)", comps[0].Label)
	})
}
