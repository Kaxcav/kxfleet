package ops

import (
	"math"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestWorkshopDiscountAndTotalsValidation(t *testing.T) {
	t.Run("desconto aceita apenas 0 a 100%", func(t *testing.T) {
		days := 30
		bp, gotDays, err := normalizeConditions(5, &days)
		require.NoError(t, err)
		require.Equal(t, 500, bp)
		require.Equal(t, 30, *gotDays)

		bp, _, err = normalizeConditions(0, nil)
		require.NoError(t, err)
		require.Equal(t, 0, bp)

		bp, _, err = normalizeConditions(100, nil)
		require.NoError(t, err)
		require.Equal(t, 10000, bp)

		for _, bad := range []float64{-0.01, -10, 100.01, 150, math.NaN(), math.Inf(1), math.Inf(-1)} {
			_, _, err := normalizeConditions(bad, nil)
			require.ErrorIs(t, err, ErrValidation)
			require.Contains(t, err.Error(), "0 e 100%")
		}
	})

	t.Run("totais do orçamento nunca aceitam valor líquido negativo", func(t *testing.T) {
		items := []normItem{
			{Kind: "part", Description: "Óleo", Qty: 30, PriceCents: 2590},
			{Kind: "service", Description: "Troca", Qty: 1, PriceCents: 8000},
		}
		gross, net, err := validateQuoteTotals(items, 500)
		require.NoError(t, err)
		require.Equal(t, int64(85700), gross)
		require.Equal(t, int64(81415), net)

		_, _, err = validateQuoteTotals(items, 15000)
		require.ErrorIs(t, err, ErrValidation)
		require.Contains(t, err.Error(), "0 e 100%")

		_, _, err = validateQuoteTotals(items, -100)
		require.ErrorIs(t, err, ErrValidation)

		_, _, err = validateQuoteTotals([]normItem{{Kind: "part", Description: "X", Qty: 1, PriceCents: -100}}, 0)
		require.ErrorIs(t, err, ErrValidation)
		require.Contains(t, err.Error(), "negativo")
	})

	t.Run("diagnóstico e rascunho recusam desconto fora de 0–100 e valores negativos", func(t *testing.T) {
		apptID := uuid.NewString()
		base := func() DiagnosticInput {
			return DiagnosticInput{
				DiscountPercent: 5,
				Appointments: []DiagnosticAppointmentInput{{
					AppointmentID: apptID,
					Outcome:       "non_compliant",
					Parts:         []DiagnosticItemInput{{Description: "Filtro", Quantity: 2, UnitPrice: 50}},
				}},
			}
		}

		ok := base()
		_, err := normalizeDiagnostic(&ok, true)
		require.NoError(t, err)

		over := base()
		over.DiscountPercent = 150
		_, err = normalizeDiagnostic(&over, true)
		require.ErrorIs(t, err, ErrValidation)
		require.Contains(t, err.Error(), "0 e 100%")

		// mesmo no rascunho (strict=false) desconto > 100 e quantidade negativa são recusados
		_, err = normalizeDiagnostic(&over, false)
		require.ErrorIs(t, err, ErrValidation)

		negDisc := base()
		negDisc.DiscountPercent = -5
		_, err = normalizeDiagnostic(&negDisc, true)
		require.ErrorIs(t, err, ErrValidation)

		negPrice := base()
		negPrice.Appointments[0].Parts[0].UnitPrice = -10
		_, err = normalizeDiagnostic(&negPrice, false)
		require.ErrorIs(t, err, ErrValidation)
		require.Contains(t, err.Error(), "negativo")

		negQty := base()
		negQty.Appointments[0].Parts[0].Quantity = -2
		_, err = normalizeDiagnostic(&negQty, false)
		require.ErrorIs(t, err, ErrValidation)
		require.Contains(t, err.Error(), "negativa")
	})

	t.Run("orçamento complementar na execução recusa desconto fora de 0–100 e valores negativos", func(t *testing.T) {
		base := func() ComplementaryInput {
			return ComplementaryInput{
				ClientID:        uuid.NewString(),
				DiscountPercent: 10,
				Appointments: []ComplementaryAppointmentInput{{
					Name:     "Vazamento adicional",
					Parts:    []DiagnosticItemInput{{Description: "Junta", Quantity: 1, UnitPrice: 120}},
					Services: []DiagnosticItemInput{{Description: "Mão de obra", UnitPrice: 80}},
				}},
			}
		}

		ok := base()
		bp, _, appts, err := normalizeComplementary(&ok)
		require.NoError(t, err)
		require.Equal(t, 1000, bp)
		require.Len(t, appts, 1)

		over := base()
		over.DiscountPercent = 150
		_, _, _, err = normalizeComplementary(&over)
		require.ErrorIs(t, err, ErrValidation)
		require.Contains(t, err.Error(), "0 e 100%")

		neg := base()
		neg.DiscountPercent = -1
		_, _, _, err = normalizeComplementary(&neg)
		require.ErrorIs(t, err, ErrValidation)
		require.Contains(t, err.Error(), "0 e 100%")

		negPrice := base()
		negPrice.Appointments[0].Services[0].UnitPrice = -50
		_, _, _, err = normalizeComplementary(&negPrice)
		require.ErrorIs(t, err, ErrValidation)
		require.Contains(t, err.Error(), "negativo")
	})
}
