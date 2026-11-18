package ops

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestAbcClassify(t *testing.T) {
	// 700 + 150 = 85% (A cobre até passar de 80%), depois 100 chega a 95% (B), o resto é C
	got := abcClassify([]float64{100, 700, 0, 50, 150})
	require.Equal(t, []string{"B", "A", "C", "C", "A"}, got)
	// sem movimento nenhum: tudo C
	require.Equal(t, []string{"C", "C"}, abcClassify([]float64{0, 0}))
	require.Empty(t, abcClassify(nil))
	// um só item com movimento é A
	require.Equal(t, []string{"A", "C"}, abcClassify([]float64{5, 0}))
}

func TestSuggestReplenishment(t *testing.T) {
	require.Equal(t, 8, suggestReplenishment(5, 2))
	require.Equal(t, 10, suggestReplenishment(5, 0))
	require.Equal(t, 5, suggestReplenishment(5, 5))
	require.Equal(t, 1, suggestReplenishment(2, 9))
}

func TestComputeStockRequestStage(t *testing.T) {
	cases := []struct {
		kind     string
		statuses []string
		want     string
	}{
		{"service_order", []string{"pending", "pending"}, "pending"},
		{"service_order", []string{"separating", "unavailable"}, "separation"},
		{"service_order", []string{"dispatched"}, "separation"},
		{"service_order", []string{"delivered", "unavailable"}, "conciliation"},
		{"service_order", []string{"delivered", "separating"}, "separation"},
		{"service_order", []string{"unavailable"}, "separation"},
		{"service_order", []string{"used", "partially_used", "unavailable"}, "done"},
		{"transfer", []string{"separating"}, "separation"},
		{"transfer", []string{"dispatched"}, "conciliation"},
		{"transfer", []string{"received", "dispatched"}, "conciliation"},
		{"transfer", []string{"received"}, "done"},
	}
	for _, c := range cases {
		require.Equal(t, c.want, computeStockRequestStage(c.kind, c.statuses), "%s %v", c.kind, c.statuses)
	}
}
