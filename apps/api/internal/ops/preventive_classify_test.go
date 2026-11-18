package ops

import (
	"testing"
	"time"
)

func day(s string) time.Time {
	t, err := time.Parse("2006-01-02", s)
	if err != nil {
		panic(err)
	}
	return t
}

func intp(v int) *int { return &v }

func intPtrEq(a, b *int) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func TestClassifyPreventiveFourSituations(t *testing.T) {
	today := day("2026-06-15")
	last := func(km int, date string) *preventiveHistory {
		h := preventiveHistory{KM: km}
		if date != "" {
			h.Date = day(date)
		}
		return &h
	}
	// régua padrão: KM prevista até 5000, perto até 1500; dias prevista até 45, perto até 15
	cases := []struct {
		name          string
		in            preventiveInput
		status        string
		decidedBy     string
		remainingKM   *int
		remainingDays *int
	}{
		{"sem histórico fica fora da régua",
			preventiveInput{Intervals: planIntervals{KM: 10000, Days: 90}, CurrentKM: 80000, Today: today, Ruler: defaultRuler},
			preventiveSemHistorico, "", nil, nil},
		{"KM em dia (restam 8000)",
			preventiveInput{Intervals: planIntervals{KM: 10000}, CurrentKM: 52000, Last: last(50000, ""), Today: today, Ruler: defaultRuler},
			preventiveEmDia, preventiveByKM, intp(8000), nil},
		{"KM prevista no limite (restam 5000)",
			preventiveInput{Intervals: planIntervals{KM: 10000}, CurrentKM: 55000, Last: last(50000, ""), Today: today, Ruler: defaultRuler},
			preventivePrevista, preventiveByKM, intp(5000), nil},
		{"KM prevista (restam 3000)",
			preventiveInput{Intervals: planIntervals{KM: 10000}, CurrentKM: 57000, Last: last(50000, ""), Today: today, Ruler: defaultRuler},
			preventivePrevista, preventiveByKM, intp(3000), nil},
		{"KM perto de vencer no limite (restam 1500)",
			preventiveInput{Intervals: planIntervals{KM: 10000}, CurrentKM: 58500, Last: last(50000, ""), Today: today, Ruler: defaultRuler},
			preventivePerto, preventiveByKM, intp(1500), nil},
		{"KM restando zero ainda é perto de vencer",
			preventiveInput{Intervals: planIntervals{KM: 10000}, CurrentKM: 60000, Last: last(50000, ""), Today: today, Ruler: defaultRuler},
			preventivePerto, preventiveByKM, intp(0), nil},
		{"KM vencida (-1000)",
			preventiveInput{Intervals: planIntervals{KM: 10000}, CurrentKM: 61000, Last: last(50000, ""), Today: today, Ruler: defaultRuler},
			preventiveVencida, preventiveByKM, intp(-1000), nil},
		{"tempo em dia (restam 76 dias)",
			preventiveInput{Intervals: planIntervals{Days: 90}, Last: last(0, "2026-06-01"), Today: today, Ruler: defaultRuler},
			preventiveEmDia, preventiveByTime, nil, intp(76)},
		{"tempo prevista (restam 30 dias)",
			preventiveInput{Intervals: planIntervals{Days: 90}, Last: last(0, "2026-04-16"), Today: today, Ruler: defaultRuler},
			preventivePrevista, preventiveByTime, nil, intp(30)},
		{"tempo perto de vencer (restam 5 dias)",
			preventiveInput{Intervals: planIntervals{Days: 90}, Last: last(0, "2026-03-22"), Today: today, Ruler: defaultRuler},
			preventivePerto, preventiveByTime, nil, intp(5)},
		{"tempo vencida em meses",
			preventiveInput{Intervals: planIntervals{Months: 3}, Last: last(0, "2026-01-15"), Today: today, Ruler: defaultRuler},
			preventiveVencida, preventiveByTime, nil, intp(-61)},
		{"pior situação entre KM e tempo: tempo vence",
			preventiveInput{Intervals: planIntervals{KM: 10000, Days: 30}, CurrentKM: 52000, Last: last(50000, "2026-04-01"), Today: today, Ruler: defaultRuler},
			preventiveVencida, preventiveByTime, intp(8000), intp(-45)},
		{"mesma situação nas duas: km_e_tempo",
			preventiveInput{Intervals: planIntervals{KM: 10000, Days: 90}, CurrentKM: 52000, Last: last(50000, "2026-06-01"), Today: today, Ruler: defaultRuler},
			preventiveEmDia, preventiveByBoth, intp(8000), nil},
		{"só olhar KM ignora a data",
			preventiveInput{Intervals: planIntervals{KM: 10000, Days: 30}, CurrentKM: 52000, Last: last(50000, "2026-01-01"), Today: today, Ruler: defaultRuler, Only: analysisKM},
			preventiveEmDia, preventiveByKM, intp(8000), nil},
		{"só olhar tempo ignora a KM",
			preventiveInput{Intervals: planIntervals{KM: 10000, Days: 30}, CurrentKM: 99000, Last: last(50000, "2026-06-10"), Today: today, Ruler: defaultRuler, Only: analysisTime},
			preventivePrevista, preventiveByTime, nil, intp(25)},
		{"régua da empresa muda a faixa",
			preventiveInput{Intervals: planIntervals{KM: 10000}, CurrentKM: 57000, Last: last(50000, ""), Today: today,
				Ruler: RulerSettings{KM: RulerLimits{Planned: 2000, Near: 500}, Days: defaultRuler.Days}},
			preventiveEmDia, preventiveByKM, intp(3000), nil},
		{"plano sem intervalo de KM não calcula KM",
			preventiveInput{Intervals: planIntervals{Days: 90}, CurrentKM: 99000, Last: last(50000, ""), Today: today, Ruler: defaultRuler, Only: analysisKM},
			preventiveSemHistorico, "", nil, nil},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := classifyPreventive(c.in)
			if got.Status != c.status || got.DecidedBy != c.decidedBy {
				t.Fatalf("situação %q/%q, esperado %q/%q", got.Status, got.DecidedBy, c.status, c.decidedBy)
			}
			if !intPtrEq(got.RemainingKM, c.remainingKM) {
				t.Errorf("KM restante %v, esperado %v", got.RemainingKM, c.remainingKM)
			}
			if c.remainingDays != nil && !intPtrEq(got.RemainingDays, c.remainingDays) {
				t.Errorf("dias restantes %v, esperado %d", got.RemainingDays, *c.remainingDays)
			}
		})
	}
}

func TestRulerValidationAndRules(t *testing.T) {
	if err := defaultRuler.validate(); err != nil {
		t.Fatalf("padrão inválido: %v", err)
	}
	bad := []RulerSettings{
		{KM: RulerLimits{Planned: 1000, Near: 1000}, Days: defaultRuler.Days},
		{KM: defaultRuler.KM, Days: RulerLimits{Planned: 10, Near: -1}},
	}
	for _, r := range bad {
		if r.validate() == nil {
			t.Errorf("régua %+v deveria ser recusada", r)
		}
	}
	want := map[string]string{
		preventiveEmDia: "REGRA 1 - PREVENTIVA EM DIA", preventivePerto: "REGRA 2 - PREVENTIVA A VENCER",
		preventivePrevista: "REGRA 3 - PREVENTIVA PROGRAMADA", preventiveVencida: "REGRA 4 - PREVENTIVA VENCIDA",
		preventiveSemHistorico: "",
	}
	for st, rule := range want {
		if got := ruleForStatus(st); got != rule {
			t.Errorf("%s: regra %q, esperado %q", st, got, rule)
		}
	}
}

func TestCalcFiltersAndPlanMatching(t *testing.T) {
	v := evalVehicle{Kind: "tractor", Brand: "Scania", Model: "R450"}
	ok := func(f CalcFilter) bool { return f.matches(v) }
	if !ok(CalcFilter{"family", "eq", "cavalo"}) || ok(CalcFilter{"family", "neq", "Cavalo"}) {
		t.Error("família")
	}
	if !ok(CalcFilter{"brand", "contains", "scan"}) || !ok(CalcFilter{"model", "not_contains", "g410"}) {
		t.Error("marca/modelo")
	}
	if !ok(CalcFilter{"category", "eq", "Cavalo"}) {
		t.Error("categoria")
	}
	if !filtersMatch(nil, v) || filtersMatch([]CalcFilter{{"brand", "eq", "Volvo"}}, v) {
		t.Error("todos os filtros precisam valer")
	}
	if !vehicleMatchesPlan("tractor", "Scania", "R450", "tractor", "") ||
		!vehicleMatchesPlan("tractor", "Scania", "R450", "tractor", "r450") ||
		vehicleMatchesPlan("tractor", "Scania", "R450", "tractor", "FH") ||
		vehicleMatchesPlan("trailer", "", "", "tractor", "") {
		t.Error("aplicação do plano ao ativo")
	}
}
