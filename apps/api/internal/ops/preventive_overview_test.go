package ops

import (
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

func TestBuildPreventiveOverview_OpenOrderScopedToOwnPlan(t *testing.T) {
	now := time.Date(2026, 11, 19, 12, 0, 0, 0, time.UTC)
	lastDate := time.Date(2026, 10, 1, 0, 0, 0, 0, time.UTC)

	vehicles := []evalVehicle{
		{
			ID: "veh-1", Plate: "ABC1D23", Fleet: "101", UnitID: "u-1", UnitName: "Matriz",
			Kind: "tractor", Brand: "Mercedes-Benz", Model: "Actros", KM: 109_000,
		},
	}
	plans := []PlanDetail{
		{ID: "plan-1", Name: "Plano Motor", VehicleKind: "tractor", Intervals: []PlanInterval{{Unit: "km", Value: 10_000}}, Enabled: true},
		{ID: "plan-2", Name: "Plano Freios", VehicleKind: "tractor", Intervals: []PlanInterval{{Unit: "km", Value: 20_000}}, Enabled: true},
		{ID: "plan-3", Name: "Plano Caixa", VehicleKind: "tractor", Intervals: []PlanInterval{{Unit: "km", Value: 30_000}}, Enabled: true},
		{ID: "plan-4", Name: "Plano Diferencial", VehicleKind: "tractor", Intervals: []PlanInterval{{Unit: "km", Value: 40_000}}, Enabled: true},
	}
	records := map[string]preventiveHistory{
		recordKey("veh-1", "plan-1"): {KM: 100_000, Date: lastDate},
		recordKey("veh-1", "plan-2"): {KM: 100_000, Date: lastDate},
		recordKey("veh-1", "plan-3"): {KM: 100_000, Date: lastDate},
		recordKey("veh-1", "plan-4"): {KM: 100_000, Date: lastDate},
	}
	openByPlan := map[string][2]string{
		recordKey("veh-1", "plan-1"): {"so-1", "OS-2026-0042"},
	}
	openByVehicle := map[string][2]string{
		"veh-1": {"so-1", "OS-2026-0042"},
	}

	settingsView := rulerView(defaultRuler, true, "", nil)
	ov := buildPreventiveOverview(vehicles, plans, records, openByPlan, openByVehicle, defaultRuler, settingsView, now)

	require.Len(t, ov.Ruler, 4)
	byPlan := map[string]PreventiveRulerRow{}
	for _, r := range ov.Ruler {
		byPlan[r.PlanID] = r
	}

	require.NotNil(t, byPlan["plan-1"].OpenOrderID)
	require.Equal(t, "so-1", *byPlan["plan-1"].OpenOrderID)
	require.NotNil(t, byPlan["plan-1"].OpenOrderCode)
	require.Equal(t, "OS-2026-0042", *byPlan["plan-1"].OpenOrderCode)

	for _, other := range []string{"plan-2", "plan-3", "plan-4"} {
		require.Nil(t, byPlan[other].OpenOrderID, "plano %s não abriu O.S. e não pode herdar a do plano-1", other)
		require.Nil(t, byPlan[other].OpenOrderCode, "plano %s não abriu O.S. e não pode herdar o código do plano-1", other)
	}

	require.Equal(t, map[string]PreventiveOpenOrder{
		"veh-1": {ID: "so-1", Code: "OS-2026-0042"},
	}, ov.VehicleOpenOrders)
}

func TestBuildPreventiveOverview_LinkedPlansAndManualOrders(t *testing.T) {
	now := time.Date(2026, 11, 19, 12, 0, 0, 0, time.UTC)
	lastDate := time.Date(2026, 10, 1, 0, 0, 0, 0, time.UTC)

	vehicles := []evalVehicle{
		{ID: "veh-1", Plate: "ABC1D23", Kind: "tractor", KM: 50_000},
		{ID: "veh-2", Plate: "XYZ9Z99", Kind: "tractor", KM: 50_000},
	}
	plans := []PlanDetail{
		{ID: "plan-1", Name: "Plano A", VehicleKind: "tractor", Intervals: []PlanInterval{{Unit: "km", Value: 10_000}}, Enabled: true},
		{ID: "plan-2", Name: "Plano B", VehicleKind: "tractor", Intervals: []PlanInterval{{Unit: "km", Value: 20_000}}, Enabled: true},
		{ID: "plan-3", Name: "Plano C", VehicleKind: "tractor", Intervals: []PlanInterval{{Unit: "km", Value: 30_000}}, Enabled: true},
	}
	records := map[string]preventiveHistory{
		recordKey("veh-1", "plan-1"): {KM: 45_000, Date: lastDate},
		recordKey("veh-1", "plan-2"): {KM: 45_000, Date: lastDate},
		recordKey("veh-1", "plan-3"): {KM: 45_000, Date: lastDate},
		recordKey("veh-2", "plan-1"): {KM: 45_000, Date: lastDate},
	}
	openByPlan := map[string][2]string{
		recordKey("veh-1", "plan-1"): {"so-1", "OS-001"},
		recordKey("veh-1", "plan-2"): {"so-1", "OS-001"},
	}
	openByVehicle := map[string][2]string{
		"veh-1": {"so-1", "OS-001"},
		"veh-2": {"so-manual", "OS-099"},
	}

	ov := buildPreventiveOverview(vehicles, plans, records, openByPlan, openByVehicle, defaultRuler, rulerView(defaultRuler, true, "", nil), now)
	byKey := map[string]PreventiveRulerRow{}
	for _, r := range ov.Ruler {
		byKey[recordKey(r.VehicleID, r.PlanID)] = r
	}

	require.NotNil(t, byKey[recordKey("veh-1", "plan-1")].OpenOrderCode)
	require.Equal(t, "OS-001", *byKey[recordKey("veh-1", "plan-1")].OpenOrderCode)
	require.NotNil(t, byKey[recordKey("veh-1", "plan-2")].OpenOrderCode)
	require.Equal(t, "OS-001", *byKey[recordKey("veh-1", "plan-2")].OpenOrderCode)
	require.Nil(t, byKey[recordKey("veh-1", "plan-3")].OpenOrderID)

	// O.S. preventiva manual sem vínculo em preventive_orders não marca nenhum plano, mas fica disponível no ativo.
	require.Nil(t, byKey[recordKey("veh-2", "plan-1")].OpenOrderID)
	require.Equal(t, PreventiveOpenOrder{ID: "so-manual", Code: "OS-099"}, ov.VehicleOpenOrders["veh-2"])
}

func TestCheckPlanOpenPreventiveOrder(t *testing.T) {
	openByPlan := map[string][2]string{
		recordKey("veh-1", "plan-1"): {"so-1", "OS-2026-0042"},
	}

	err := checkPlanOpenPreventiveOrder(openByPlan, "veh-1", "plan-1", "")
	require.ErrorIs(t, err, ErrValidation)
	require.Contains(t, err.Error(), "OS-2026-0042")

	err = checkPlanOpenPreventiveOrder(openByPlan, "veh-1", "plan-1", "so-1")
	require.ErrorIs(t, err, ErrValidation)
	require.Contains(t, err.Error(), "já está vinculada")

	// Outro plano do mesmo ativo pode tanto criar uma nova O.S. quanto vincular à O.S. existente.
	require.NoError(t, checkPlanOpenPreventiveOrder(openByPlan, "veh-1", "plan-2", ""))
	require.NoError(t, checkPlanOpenPreventiveOrder(openByPlan, "veh-1", "plan-2", "so-1"))
}

func TestValidateServiceCenterForWrite_RequiresAtLeastOneBox(t *testing.T) {
	for _, bad := range []int{-5, -1} {
		_, err := validateServiceCenterForWrite(ServiceCenter{
			Name:          "Oficina Central",
			State:         "SP",
			CapacityBoxes: bad,
		})
		require.ErrorIs(t, err, ErrValidation, "boxes=%d", bad)
		require.Equal(t, "Informe ao menos 1 box de atendimento.", err.Error(), "boxes=%d", bad)
	}
	// 0 no struct é "não informado" (criação usa 1, edição mantém); o 0 digitado é recusado no corpo
	_, err := validateServiceCenterForWrite(ServiceCenter{Name: "Oficina Central", State: "SP"})
	require.NoError(t, err)
	require.True(t, boxesBelowOne([]byte(`{"name":"x","capacity_boxes":0}`)))
	require.True(t, boxesBelowOne([]byte(`{"name":"x","capacity_boxes":-2}`)))
	require.False(t, boxesBelowOne([]byte(`{"name":"x","capacity_boxes":3}`)))
	require.False(t, boxesBelowOne([]byte(`{"name":"x"}`)))
	require.False(t, boxesBelowOne([]byte(`{"name":"x","capacity_boxes":null}`)))

	clean, err := validateServiceCenterForWrite(ServiceCenter{
		Name:          "  Oficina Central  ",
		State:         "sp",
		CapacityBoxes: 4,
	})
	require.NoError(t, err)
	require.Equal(t, "Oficina Central", clean.Name)
	require.Equal(t, "SP", clean.State)
	require.Equal(t, 4, clean.CapacityBoxes)
}
