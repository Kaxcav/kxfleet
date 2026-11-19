package ops

import (
	"errors"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestIsQuoteOpenForSupplier(t *testing.T) {
	require.True(t, isQuoteOpenForSupplier(PhaseRegulation, false))
	require.True(t, isQuoteOpenForSupplier(PhaseQuoting, false))
	require.False(t, isQuoteOpenForSupplier(PhaseQuoting, true))
	require.False(t, isQuoteOpenForSupplier(PhaseTechnicalApproval, false))
	require.False(t, isQuoteOpenForSupplier(PhaseCommercialApproval, false))
	require.False(t, isQuoteOpenForSupplier(PhasePurchaseOrders, false))
	require.False(t, isQuoteOpenForSupplier(PhaseCompleted, false))
}

func TestValidatePortalQuotePayload(t *testing.T) {
	t.Run("recusa envio sem escolha de disponibilidade", func(t *testing.T) {
		for _, payload := range []map[string]any{
			{"unit_price": 45.0, "lead_days": 2.0},
			{"unit_price": 45.0, "lead_days": 2.0, "availability": ""},
			{"unit_price": 45.0, "lead_days": 2.0, "availability": "talvez"},
			{"unit_price": 45.0, "lead_days": 2.0, "in_stock": nil},
			{"unit_price": 45.0, "lead_days": 2.0, "in_stock": "sim"},
		} {
			_, err := validatePortalQuotePayload(payload)
			require.True(t, errors.Is(err, ErrValidation), "payload %v deveria falhar com ErrValidation", payload)
		}
	})

	t.Run("aceita em estoque com prazo zero ou positivo", func(t *testing.T) {
		inStock, err := validatePortalQuotePayload(map[string]any{"unit_price": 45.0, "lead_days": 0.0, "availability": "in_stock"})
		require.NoError(t, err)
		require.True(t, inStock)

		inStock, err = validatePortalQuotePayload(map[string]any{"unit_price": 45.0, "lead_days": 2.0, "in_stock": true})
		require.NoError(t, err)
		require.True(t, inStock)
	})

	t.Run("sob encomenda exige prazo de pelo menos 1 dia e grava in_stock falso", func(t *testing.T) {
		_, err := validatePortalQuotePayload(map[string]any{"unit_price": 45.0, "lead_days": 0.0, "availability": "on_order"})
		require.True(t, errors.Is(err, ErrValidation))

		inStock, err := validatePortalQuotePayload(map[string]any{"unit_price": 45.0, "lead_days": 5.0, "availability": "on_order"})
		require.NoError(t, err)
		require.False(t, inStock)

		inStock, err = validatePortalQuotePayload(map[string]any{"unit_price": 45.0, "lead_days": 3.0, "in_stock": false})
		require.NoError(t, err)
		require.False(t, inStock)
	})

	t.Run("recusa preço zero ou negativo", func(t *testing.T) {
		_, err := validatePortalQuotePayload(map[string]any{"unit_price": 0.0, "lead_days": 2.0, "availability": "in_stock"})
		require.True(t, errors.Is(err, ErrValidation))
	})
}

func TestBuildQuoteMapOnOrderAvailability(t *testing.T) {
	items := []ItemInput{{ID: "item-1", Quantity: 10, ReferencePrice: 50}}
	suppliers := []string{"Estoque SA", "Encomenda Ltda", "Sem Peça"}
	quotes := []QuoteInput{
		{ItemID: "item-1", SupplierName: "Estoque SA", UnitPrice: 48, LeadDays: 1, Brand: "Mann", InStock: true},
		{ItemID: "item-1", SupplierName: "Encomenda Ltda", UnitPrice: 42, LeadDays: 5, Brand: "Tecfil", InStock: false},
		{ItemID: "item-1", SupplierName: "Sem Peça", UnitPrice: 0, LeadDays: 0, InStock: false},
	}

	rows := BuildQuoteMap(items, suppliers, quotes)
	require.Len(t, rows, 1)
	require.Len(t, rows[0].Cells, 3)

	inStockCell := rows[0].Cells[0]
	require.True(t, inStockCell.Available)
	require.False(t, inStockCell.Unavailable)
	require.True(t, inStockCell.InStock)
	require.True(t, inStockCell.Fastest)

	onOrderCell := rows[0].Cells[1]
	require.True(t, onOrderCell.Available, "proposta sob encomenda com preço não pode virar Indisponível")
	require.False(t, onOrderCell.Unavailable)
	require.False(t, onOrderCell.InStock)
	require.True(t, onOrderCell.BestPrice)

	unavailCell := rows[0].Cells[2]
	require.False(t, unavailCell.Available)
	require.True(t, unavailCell.Unavailable)
}
