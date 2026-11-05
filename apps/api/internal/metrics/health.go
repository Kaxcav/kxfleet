package metrics

import "fmt"

// Health score da Parte 8.3 — função pura (sem IO), espelhada em
// apps/web/src/lib/health.ts (mesma fórmula, mesmos pesos e labels):
//
//	score = clamp(100
//	  − Σ NC abertas (critical 25, high 10, medium 5, low 2)
//	  − min(30, 5 × max(0, dias_sem_checklist − cadência))
//	  − (15 se último resultado = rejected), 0, 100)
//
// health_components = [{kind, label, delta}] com delta ≤ 0 e labels pt-BR.
// Ordem determinística: NCs por severidade desc, dias sem checklist, rejeição.

// ncWeights são os pesos por severidade (Parte 8.3).
var ncWeights = []struct {
	Severity string
	Weight   int
	LabelOne string
	LabelMany string
}{
	{"critical", 25, "%d NC crítica aberta", "%d NCs críticas abertas"},
	{"high", 10, "%d NC alta aberta", "%d NCs altas abertas"},
	{"medium", 5, "%d NC média aberta", "%d NCs médias abertas"},
	{"low", 2, "%d NC baixa aberta", "%d NCs baixas abertas"},
}

// HealthComponent é uma linha da explicação do score (delta ≤ 0).
type HealthComponent struct {
	Kind  string `json:"kind"`
	Label string `json:"label"`
	Delta int    `json:"delta"`
}

// HealthInput é o conjunto de fatores do score.
type HealthInput struct {
	// OpenBySeverity: NCs com status open/in_progress por severidade.
	OpenBySeverity map[string]int
	// DaysWithoutChecklist: dias civis (fuso da unidade) desde o último
	// checklist do veículo.
	DaysWithoutChecklist int
	// CadenceDays: checklist_cadence_days do tenant (default 1).
	CadenceDays int
	// LastResult: approved | approved_with_restrictions | rejected | "" (nenhum).
	LastResult string
}

// ComputeHealth calcula o score (0–100) e os componentes da explicação.
func ComputeHealth(in HealthInput) (int, []HealthComponent) {
	if in.CadenceDays < 1 {
		in.CadenceDays = 1
	}
	components := []HealthComponent{}
	score := 100
	for _, w := range ncWeights {
		n := in.OpenBySeverity[w.Severity]
		if n <= 0 {
			continue
		}
		delta := -w.Weight * n
		label := fmt.Sprintf(w.LabelMany, n)
		if n == 1 {
			label = fmt.Sprintf(w.LabelOne, n)
		}
		components = append(components, HealthComponent{
			Kind:  "nc_open_" + w.Severity,
			Label: label,
			Delta: delta,
		})
		score += delta
	}
	if excess := in.DaysWithoutChecklist - in.CadenceDays; excess > 0 {
		delta := -5 * excess
		if delta < -30 {
			delta = -30
		}
		components = append(components, HealthComponent{
			Kind:  "days_without_checklist",
			Label: fmt.Sprintf("Sem checklist há %d dias (cadência: %d)", in.DaysWithoutChecklist, in.CadenceDays),
			Delta: delta,
		})
		score += delta
	}
	if in.LastResult == "rejected" {
		components = append(components, HealthComponent{
			Kind:  "last_result_rejected",
			Label: "Último checklist rejeitado",
			Delta: -15,
		})
		score -= 15
	}
	if score < 0 {
		score = 0
	}
	if score > 100 {
		score = 100
	}
	return score, components
}
