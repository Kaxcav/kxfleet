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

func TestClassifyPreventive(t *testing.T) {
	today := day("2026-06-15")
	last := func(km int, date string) *preventiveHistory {
		h := preventiveHistory{KM: km}
		if date != "" {
			h.Date = day(date)
		}
		return &h
	}

	cases := []struct {
		name          string
		in            preventiveInput
		status        string
		decidedBy     string
		remainingKM   *int
		remainingDays *int
	}{
		{
			name:   "sem histórico não é vencida",
			in:     preventiveInput{IntervalKM: 10000, IntervalDays: 90, WarningKM: 1500, CurrentKM: 80000, Last: nil, Today: today},
			status: preventiveSemHistorico,
		},
		{
			name:        "só KM em dia",
			in:          preventiveInput{IntervalKM: 10000, WarningKM: 1500, CurrentKM: 52000, Last: last(50000, ""), Today: today},
			status:      preventiveEmDia,
			decidedBy:   preventiveByKM,
			remainingKM: intp(8000),
		},
		{
			name:        "só KM perto de vencer (no limite do aviso)",
			in:          preventiveInput{IntervalKM: 10000, WarningKM: 1500, CurrentKM: 58500, Last: last(50000, ""), Today: today},
			status:      preventiveProxima,
			decidedBy:   preventiveByKM,
			remainingKM: intp(1500),
		},
		{
			name:        "só KM vencida",
			in:          preventiveInput{IntervalKM: 10000, WarningKM: 1500, CurrentKM: 61000, Last: last(50000, ""), Today: today},
			status:      preventiveVencida,
			decidedBy:   preventiveByKM,
			remainingKM: intp(-1000),
		},
		{
			name:          "só tempo em dia",
			in:            preventiveInput{IntervalDays: 90, Last: last(0, "2026-05-15"), Today: today},
			status:        preventiveEmDia,
			decidedBy:     preventiveByTime,
			remainingDays: intp(59),
		},
		{
			name:          "só tempo vencida",
			in:            preventiveInput{IntervalDays: 90, Last: last(0, "2026-03-01"), Today: today},
			status:        preventiveVencida,
			decidedBy:     preventiveByTime,
			remainingDays: intp(-16),
		},
		{
			name:          "no dia exato do vencimento ainda não está vencida",
			in:            preventiveInput{IntervalDays: 30, Last: last(0, "2026-05-16"), Today: today},
			status:        preventiveProxima,
			decidedBy:     preventiveByTime,
			remainingDays: intp(0),
		},
		{
			name:          "KM em dia, tempo vencido: tempo decide",
			in:            preventiveInput{IntervalKM: 10000, IntervalDays: 90, WarningKM: 1500, CurrentKM: 52000, Last: last(50000, "2026-01-01"), Today: today},
			status:        preventiveVencida,
			decidedBy:     preventiveByTime,
			remainingKM:   intp(8000),
			remainingDays: intp(-75),
		},
		{
			name:          "KM vencido, tempo em dia: KM decide",
			in:            preventiveInput{IntervalKM: 10000, IntervalDays: 90, WarningKM: 1500, CurrentKM: 65000, Last: last(50000, "2026-06-01"), Today: today},
			status:        preventiveVencida,
			decidedBy:     preventiveByKM,
			remainingKM:   intp(-5000),
			remainingDays: intp(76),
		},
		{
			name:          "empate na mesma situação: os dois decidem",
			in:            preventiveInput{IntervalKM: 10000, IntervalDays: 90, WarningKM: 1500, CurrentKM: 70000, Last: last(50000, "2026-01-01"), Today: today},
			status:        preventiveVencida,
			decidedBy:     preventiveByBoth,
			remainingKM:   intp(-10000),
			remainingDays: intp(-75),
		},
		{
			name:          "aviso do tempo é a mesma fração do ciclo do aviso de KM",
			in:            preventiveInput{IntervalKM: 10000, IntervalDays: 100, WarningKM: 1500, CurrentKM: 51000, Last: last(50000, "2026-03-22"), Today: today},
			status:        preventiveProxima, // faltam 15 dias; aviso = 15% de 100 dias = 15
			decidedBy:     preventiveByTime,
			remainingKM:   intp(9000),
			remainingDays: intp(15),
		},
		{
			name:   "histórico sem KM registrado e plano só de KM não dá para calcular",
			in:     preventiveInput{IntervalKM: 10000, WarningKM: 1500, CurrentKM: 90000, Last: last(0, "2026-06-01"), Today: today},
			status: preventiveSemHistorico,
		},
		{
			name:          "histórico sem KM mas plano com tempo: só o tempo decide",
			in:            preventiveInput{IntervalKM: 10000, IntervalDays: 90, WarningKM: 1500, CurrentKM: 90000, Last: last(0, "2026-06-01"), Today: today},
			status:        preventiveEmDia,
			decidedBy:     preventiveByTime,
			remainingDays: intp(76),
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := classifyPreventive(tc.in)
			if got.Status != tc.status {
				t.Fatalf("situação = %q, esperado %q", got.Status, tc.status)
			}
			if got.DecidedBy != tc.decidedBy {
				t.Fatalf("decidiu = %q, esperado %q", got.DecidedBy, tc.decidedBy)
			}
			if !equalIntPtr(got.RemainingKM, tc.remainingKM) {
				t.Fatalf("KM faltante = %v, esperado %v", deref(got.RemainingKM), deref(tc.remainingKM))
			}
			if !equalIntPtr(got.RemainingDays, tc.remainingDays) {
				t.Fatalf("dias restantes = %v, esperado %v", deref(got.RemainingDays), deref(tc.remainingDays))
			}
		})
	}
}

func TestClassifyPreventiveDatas(t *testing.T) {
	got := classifyPreventive(preventiveInput{
		IntervalDays: 45, Last: &preventiveHistory{Date: day("2026-01-10")}, Today: day("2026-01-11"),
	})
	if got.NextDate == nil || got.NextDate.Format("2006-01-02") != "2026-02-24" {
		t.Fatalf("próxima data = %v, esperado 2026-02-24", got.NextDate)
	}
}

func TestPreventiveTriggerMode(t *testing.T) {
	if preventiveTriggerMode(10000, 90) != "hybrid" || preventiveTriggerMode(10000, 0) != "odometer" || preventiveTriggerMode(0, 90) != "calendar" {
		t.Fatal("modo de cálculo não acompanha os intervalos informados")
	}
}

func intp(v int) *int { return &v }

func equalIntPtr(a, b *int) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func deref(p *int) any {
	if p == nil {
		return nil
	}
	return *p
}
