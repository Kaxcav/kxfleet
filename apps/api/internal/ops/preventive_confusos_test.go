package ops

import (
	"errors"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestPlanVehicleKindsAndLegacyLight(t *testing.T) {
	basePlan := func(kind string) PlanDetail {
		return PlanDetail{
			Name:        "Plano Revisão",
			VehicleKind: kind,
			Intervals:   []PlanInterval{{Unit: "km", Value: 10000}},
			Categories:  []PlanCategory{{Name: "Motor", Items: []PlanItem{{Name: "Troca de óleo"}}}},
		}
	}

	t.Run("aceita todos os tipos do cadastro de ativos e mantém planos antigos gravados como light", func(t *testing.T) {
		for _, kind := range []string{"tractor", "trailer", "truck", "van", "utility", "other", "light"} {
			p := basePlan(kind)
			require.NoError(t, p.normalize(), kind)
		}
		bad := basePlan("bus")
		err := bad.normalize()
		require.ErrorIs(t, err, ErrValidation)
		require.Contains(t, err.Error(), "tipo de ativo")
	})

	t.Run("casa cada tipo específico sem misturar caminhão com van, preservando light para planos legados", func(t *testing.T) {
		require.True(t, vehicleMatchesPlan("truck", "Volvo", "VM 270", "truck", ""))
		require.False(t, vehicleMatchesPlan("van", "Mercedes", "Sprinter", "truck", ""))
		require.True(t, vehicleMatchesPlan("van", "Mercedes", "Sprinter", "van", "sprinter"))
		require.True(t, vehicleMatchesPlan("utility", "Fiat", "Fiorino", "utility", ""))
		require.True(t, vehicleMatchesPlan("other", "JCB", "3CX", "other", ""))

		// Plano antigo salvo com "light" continua alcançando caminhão, van, utilitário e outro.
		for _, legacyChild := range []string{"truck", "van", "utility", "other"} {
			require.True(t, vehicleMatchesPlan(legacyChild, "Marca", "Modelo", "light", ""), legacyChild)
		}
		require.False(t, vehicleMatchesPlan("tractor", "Volvo", "FH", "light", ""))
	})

	t.Run("traduz restrição antiga do banco em mensagem amigável", func(t *testing.T) {
		err := mapPlanWriteError(errors.New("ERROR: new row violates check constraint \"preventive_plans_vehicle_kind_check\""))
		require.ErrorIs(t, err, ErrValidation)
		require.Contains(t, err.Error(), "tipo de ativo")
	})
}

func TestCalculatorTriggerAndInitialSchedule(t *testing.T) {
	strPtr := func(v string) *string { return &v }

	t.Run("normaliza a origem da execução para manual ou schedule", func(t *testing.T) {
		require.Equal(t, "manual", normalizeCalcTrigger("manual"))
		require.Equal(t, "manual", normalizeCalcTrigger(""))
		require.Equal(t, "schedule", normalizeCalcTrigger("schedule"))
	})

	t.Run("marca last_scheduled_on como hoje quando o horário configurado já passou no fuso da empresa", func(t *testing.T) {
		// 22:05 em America/Sao_Paulo = 01:05 UTC do dia seguinte
		lateNightUTC := time.Date(2026, 11, 19, 1, 5, 0, 0, time.UTC)

		gotPast := initialScheduledDate(lateNightUTC, "America/Sao_Paulo", strPtr("08:00"))
		require.NotNil(t, gotPast)
		require.Equal(t, "2026-11-18", *gotPast)

		gotFuture := initialScheduledDate(lateNightUTC, "America/Sao_Paulo", strPtr("23:30"))
		require.Nil(t, gotFuture)

		require.Nil(t, initialScheduledDate(lateNightUTC, "America/Sao_Paulo", nil))
	})
}
