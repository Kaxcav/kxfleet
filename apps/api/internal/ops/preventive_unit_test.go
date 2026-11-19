package ops

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestPreventiveRecordValidation(t *testing.T) {
	today := time.Date(2026, 11, 18, 0, 0, 0, 0, time.UTC)
	intPtr := func(v int) *int { return &v }

	t.Run("formata KM no padrão brasileiro", func(t *testing.T) {
		require.Equal(t, "0 km", formatKM(0))
		require.Equal(t, "950 km", formatKM(950))
		require.Equal(t, "10.000 km", formatKM(10000))
		require.Equal(t, "312.000 km", formatKM(312000))
		require.Equal(t, "1.009.999 km", formatKM(1009999))
	})

	t.Run("recusa KM acima do odômetro atual do ativo com a mensagem exata em português", func(t *testing.T) {
		_, _, err := validatePreventiveRecordInput(PreventiveRecordInput{
			VehicleID: "veh-1",
			PlanID:    "plan-1",
			DoneAt:    "2026-10-01",
			KM:        intPtr(999999),
		}, 312000, true, today)
		require.ErrorIs(t, err, ErrValidation)
		require.Equal(t, "O KM da última preventiva não pode passar do odômetro atual do ativo (312.000 km).", err.Error())

		// igual ao odômetro atual é aceito
		done, km, err := validatePreventiveRecordInput(PreventiveRecordInput{
			VehicleID: "veh-1",
			PlanID:    "plan-1",
			DoneAt:    "2026-10-01",
			KM:        intPtr(312000),
		}, 312000, true, today)
		require.NoError(t, err)
		require.Equal(t, "2026-10-01", done.Format("2006-01-02"))
		require.Equal(t, 312000, *km)

		// plano só por tempo com KM opcional informado acima do odômetro também recusa
		_, _, err = validatePreventiveRecordInput(PreventiveRecordInput{
			VehicleID: "veh-1",
			PlanID:    "plan-tempo",
			DoneAt:    "2026-10-01",
			KM:        intPtr(312001),
		}, 312000, false, today)
		require.ErrorIs(t, err, ErrValidation)
		require.Equal(t, "O KM da última preventiva não pode passar do odômetro atual do ativo (312.000 km).", err.Error())
	})

	t.Run("recusa data no futuro, KM negativa e falta de KM quando o plano exige", func(t *testing.T) {
		_, _, err := validatePreventiveRecordInput(PreventiveRecordInput{
			VehicleID: "veh-1",
			PlanID:    "plan-1",
			DoneAt:    "2026-11-19",
			KM:        intPtr(300000),
		}, 312000, true, today)
		require.ErrorIs(t, err, ErrValidation)
		require.Equal(t, "A data da última preventiva não pode ser no futuro.", err.Error())

		// data igual a hoje é aceita
		_, _, err = validatePreventiveRecordInput(PreventiveRecordInput{
			VehicleID: "veh-1",
			PlanID:    "plan-1",
			DoneAt:    "2026-11-18",
			KM:        intPtr(300000),
		}, 312000, true, today)
		require.NoError(t, err)

		_, _, err = validatePreventiveRecordInput(PreventiveRecordInput{
			VehicleID: "veh-1",
			PlanID:    "plan-1",
			DoneAt:    "2026-10-01",
			KM:        intPtr(-5),
		}, 312000, false, today)
		require.ErrorIs(t, err, ErrValidation)
		require.Equal(t, "A KM não pode ser negativa.", err.Error())

		_, _, err = validatePreventiveRecordInput(PreventiveRecordInput{
			VehicleID: "veh-1",
			PlanID:    "plan-1",
			DoneAt:    "2026-10-01",
			KM:        nil,
		}, 312000, true, today)
		require.ErrorIs(t, err, ErrValidation)
		require.Contains(t, err.Error(), "intervalo em KM")

		_, _, err = validatePreventiveRecordInput(PreventiveRecordInput{
			VehicleID: "",
			PlanID:    "plan-1",
			DoneAt:    "2026-10-01",
		}, 312000, false, today)
		require.ErrorIs(t, err, ErrValidation)

		_, _, err = validatePreventiveRecordInput(PreventiveRecordInput{
			VehicleID: "veh-1",
			PlanID:    "plan-1",
			DoneAt:    "18/11/2026",
		}, 312000, false, today)
		require.ErrorIs(t, err, ErrValidation)
	})
}
