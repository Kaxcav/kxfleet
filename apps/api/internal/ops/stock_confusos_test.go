package ops

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestValidateStockItemQuantities(t *testing.T) {
	t.Run("recusa saldo inicial negativo com aviso específico", func(t *testing.T) {
		err := validateStockItemQuantities(0, 0, -4)
		require.ErrorIs(t, err, ErrValidation)
		require.Equal(t, "O saldo inicial não pode ser negativo.", err.Error())
	})

	t.Run("recusa estoque mínimo e ponto de reposição negativos e aceita zero ou mais", func(t *testing.T) {
		err := validateStockItemQuantities(-1, 0, 0)
		require.ErrorIs(t, err, ErrValidation)
		require.Equal(t, "O estoque mínimo não pode ser negativo.", err.Error())

		err = validateStockItemQuantities(0, -2, 0)
		require.ErrorIs(t, err, ErrValidation)
		require.Equal(t, "O ponto de reposição não pode ser negativo.", err.Error())

		require.NoError(t, validateStockItemQuantities(0, 0, 0))
		require.NoError(t, validateStockItemQuantities(5, 10, 20))
	})
}

func TestAssetFieldOptionsUsesOdometro(t *testing.T) {
	found := false
	for _, opt := range AssetFieldOptions {
		require.False(t, strings.Contains(strings.ToLower(opt.Label), "hodômetro"), "não deve usar Hodômetro com H: %s", opt.Label)
		if opt.Key == "odometer_km" {
			found = true
			require.Equal(t, "Odômetro (km)", opt.Label)
		}
	}
	require.True(t, found, "opção odometer_km deve existir")
}
