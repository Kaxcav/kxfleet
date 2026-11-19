package ops

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestDuplicatePartSKUErrorAndNormalize(t *testing.T) {
	t.Run("mensagem exata de SKU repetido inclui o código informado", func(t *testing.T) {
		err := duplicatePartSKUError(" FLT-OL-001 ")
		require.ErrorIs(t, err, ErrValidation)
		require.Equal(t, "Já existe uma peça com o SKU FLT-OL-001.", err.Error())
	})

	t.Run("normaliza peça nova aceitando prazo zero e recusando custo negativo", func(t *testing.T) {
		clean, err := normalizeNewPartCatalogItem(PartCatalogItem{
			SKU:      " FLT-001 ",
			Name:     " Filtro de óleo ",
			UnitCost: 45.9,
			SLAHours: 0,
		})
		require.NoError(t, err)
		require.Equal(t, "FLT-001", clean.SKU)
		require.Equal(t, "Filtro de óleo", clean.Name)
		require.Equal(t, "C", clean.ABCCurve)
		require.Equal(t, 45.9, clean.UnitCost)
		require.Equal(t, 0, clean.SLAHours)

		_, err = normalizeNewPartCatalogItem(PartCatalogItem{SKU: "FLT-001", Name: "Filtro", UnitCost: -1})
		require.ErrorIs(t, err, ErrValidation)
	})
}

func TestValidateNewPartRequest(t *testing.T) {
	t.Run("recusa quantidade zero ou negativa com o motivo em português", func(t *testing.T) {
		for _, qty := range []int{0, -1, -10} {
			_, err := validateNewPartRequest(PartRequestItem{
				PartID:    "part-1",
				VehicleID: "veh-1",
				Quantity:  qty,
			})
			require.ErrorIs(t, err, ErrValidation)
			require.Equal(t, "A quantidade mínima é 1.", err.Error())
		}

		clean, err := validateNewPartRequest(PartRequestItem{
			PartID:    " part-1 ",
			VehicleID: " veh-1 ",
			Quantity:  2,
		})
		require.NoError(t, err)
		require.Equal(t, "part-1", clean.PartID)
		require.Equal(t, "veh-1", clean.VehicleID)
		require.Equal(t, 2, clean.Quantity)
	})
}
