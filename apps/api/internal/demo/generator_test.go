package demo

// generator_test.go — aceite TestGeneratorDistributions (Parte 9, ETAPA 7):
// as taxas do gerador reproduzem o especificado — ~48% dos checklists com
// ≥ 1 NOK, ~0,6 NC/checklist, NOK crítico em ~0,3% e as proporções relativas
// das categorias de NC observadas (117/45/31/8/8/4/4/1/1 sobre 219).

import (
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	genapi "kxfleet/api/internal/gen/api"
)

// fakeVehicle fabrica um trator fictício estável para o teste.
func fakeVehicle(i int) Vehicle {
	return Vehicle{
		ID:         demoID(fmt.Sprintf("test-tractor/%d", i)),
		UnitID:     unitID(TenantTransnorte, "BET"),
		Plate:      fmt.Sprintf("TST%04d", i),
		UnitIndex:  2, // Betim — unidade não elevada
		Lat:        -19.9678,
		Lng:        -44.1983,
		OdometerKm: 100000 + i*700,
	}
}

func fakeInspector() Inspector {
	uid := demoID("test-inspector/1")
	return Inspector{UserID: uid, DeviceID: deviceID(uid), UnitID: unitID(TenantTransnorte, "BET")}
}

// observedWeights é a distribuição observada da Parte 9 (proporções).
var observedWeights = map[string]float64{
	"CONTRA_GOLPE":    117.0 / 219,
	"BORRACHAO":       45.0 / 219,
	"LAUDO_OPACIDADE": 31.0 / 219,
	"PROT_EVA":        8.0 / 219,
	"SELO_VISTORIA":   8.0 / 219,
	"OLEO":            4.0 / 219,
	"PARA_BRISA":      4.0 / 219,
	"CABOS_ACO":       1.0 / 219,
	"PNEUS":           1.0 / 219,
}

func TestGeneratorDistributions(t *testing.T) {
	// Data de referência fixa: com time.Now() a amostra mudava a cada dia e a conferência da
	// segunda-feira oscilava entre +10% e +16% (o gerador aplica +20%; o resto é sorteio).
	now := time.Date(2026, time.November, 4, 12, 0, 0, 0, time.UTC)
	const vehicles = 240
	const days = 30 // dias 30..61 atrás: fora da janela elevada de 21 dias

	type acc struct {
		checklists, withNOK, ncs, criticals, answered int
		byCategory                                    map[string]int
		nokByWeekday                                  [7]int
		answeredByWeekday                             [7]int
	}
	a := acc{byCategory: map[string]int{}}

	for v := 0; v < vehicles; v++ {
		tractor := fakeVehicle(v)
		for d := 30; d < 30+days; d++ {
			p, err := Generate(GenerateOptions{
				Tenant: TenantTransnorte, TenantID: tenantID(TenantTransnorte),
				VersionID: templateVersionID(TenantTransnorte),
				UnitIndex: 2, Tractor: tractor, Trailer: nil, Inspector: fakeInspector(),
				DaysAgo: d, CadenceDays: 1, Now: now,
			})
			require.NoError(t, err)
			a.checklists++
			if p.NOKCount > 0 {
				a.withNOK++
			}
			a.ncs += p.NOKCount
			wd := int(p.CompletedAt.Weekday())
			for _, it := range p.Items {
				if it.Answer != genapi.Na {
					a.answered++
					a.answeredByWeekday[wd]++
				}
				if it.Answer == genapi.Nok {
					a.nokByWeekday[wd]++
					if it.NcCategory != "" {
						a.byCategory[it.NcCategory]++
					}
					if it.Severity == "critical" {
						a.criticals++
					}
				}
			}
		}
	}

	n := float64(a.checklists)
	fracNOK := float64(a.withNOK) / n
	ncsPerCl := float64(a.ncs) / n
	critRate := float64(a.criticals) / n

	t.Logf("checklists=%d fracNOK=%.3f ncs/cl=%.3f crit=%.4f", a.checklists, fracNOK, ncsPerCl, critRate)

	// ≈48% dos checklists com ≥ 1 NOK no spec vem de 1,7% uniforme; o ajuste
	// das posições raras/bloqueantes baixa para ~44-46% — tolerância ±4pp.
	require.InDelta(t, 0.45, fracNOK, 0.04, "fração de checklists com ≥ 1 NOK")
	// ≈0,6 NC por checklist.
	require.InDelta(t, 0.58, ncsPerCl, 0.06, "NCs por checklist")
	// NOK crítico em ~0,3% dos checklists (forçado; natural ~0,02%).
	require.InDelta(t, 0.003, critRate, 0.0015, "taxa de NOK crítico")

	// proporções relativas das categorias vs. observado
	totalNC := 0
	for _, c := range a.byCategory {
		totalNC += c
	}
	require.Greater(t, totalNC, 0)
	// tolerâncias por categoria: cg absorve o desvio dos itens bloqueantes
	// (taxa natural ~0 para não floodar bloqueios) — ver decisoes-pendentes.
	tolerance := map[string]float64{
		"CONTRA_GOLPE": 0.04, "BORRACHAO": 0.025, "LAUDO_OPACIDADE": 0.025,
		"PROT_EVA": 0.025, "SELO_VISTORIA": 0.025, "OLEO": 0.025,
		"PARA_BRISA": 0.025, "CABOS_ACO": 0.03, "PNEUS": 0.03,
	}
	for cat, w := range observedWeights {
		got := float64(a.byCategory[cat]) / float64(totalNC)
		t.Logf("categoria %s: got=%.4f want=%.4f", cat, got, w)
		require.InDelta(t, w, got, tolerance[cat], "proporção da categoria %s", cat)
	}

	// sazonalidade semanal: segunda-feira (weekday 1) com taxa de NOK/item
	// ~20% acima dos demais dias.
	mondayRate := float64(a.nokByWeekday[1]) / float64(max(1, a.answeredByWeekday[1]))
	var otherNok, otherAns int
	for wd := 0; wd < 7; wd++ {
		if wd == 1 {
			continue
		}
		otherNok += a.nokByWeekday[wd]
		otherAns += a.answeredByWeekday[wd]
	}
	otherRate := float64(otherNok) / float64(otherAns)
	t.Logf("taxa nok/item segunda=%.4f demais=%.4f", mondayRate, otherRate)
	require.Greater(t, mondayRate, otherRate*1.10,
		"segunda-feira deve ter taxa de NOK claramente maior (+20% projetado)")
}
