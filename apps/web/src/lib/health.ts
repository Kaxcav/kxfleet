// Health score da Parte 8.3 — espelho puro de apps/api/internal/metrics/health.go
// (mesma fórmula, mesmos pesos e labels pt-BR; mudou lá, muda aqui):
//
//	score = clamp(100
//	  − Σ NC abertas (critical 25, high 10, medium 5, low 2)
//	  − min(30, 5 × max(0, dias_sem_checklist − cadência))
//	  − (15 se último resultado = rejected), 0, 100)
//
// Ordem determinística dos componentes: NCs por severidade desc, dias sem
// checklist, rejeição.

export interface HealthComponent {
  kind: string;
  label: string;
  delta: number; // ≤ 0
}

export interface HealthInput {
  /** NCs com status open/in_progress por severidade. */
  openBySeverity: Partial<Record<"critical" | "high" | "medium" | "low", number>>;
  /** Dias civis (fuso da unidade) desde o último checklist do veículo. */
  daysWithoutChecklist: number;
  /** checklist_cadence_days do tenant (default 1). */
  cadenceDays: number;
  /** approved | approved_with_restrictions | rejected | "" (nenhum). */
  lastResult: string;
}

const NC_WEIGHTS: ReadonlyArray<{
  severity: "critical" | "high" | "medium" | "low";
  weight: number;
  labelOne: (n: number) => string;
  labelMany: (n: number) => string;
}> = [
  {
    severity: "critical",
    weight: 25,
    labelOne: (n) => `${n} NC crítica aberta`,
    labelMany: (n) => `${n} NCs críticas abertas`,
  },
  {
    severity: "high",
    weight: 10,
    labelOne: (n) => `${n} NC alta aberta`,
    labelMany: (n) => `${n} NCs altas abertas`,
  },
  {
    severity: "medium",
    weight: 5,
    labelOne: (n) => `${n} NC média aberta`,
    labelMany: (n) => `${n} NCs médias abertas`,
  },
  {
    severity: "low",
    weight: 2,
    labelOne: (n) => `${n} NC baixa aberta`,
    labelMany: (n) => `${n} NCs baixas abertas`,
  },
];

/** computeHealth calcula o score (0–100) e os componentes da explicação. */
export function computeHealth(input: HealthInput): {
  score: number;
  components: HealthComponent[];
} {
  const cadenceDays = Math.max(1, input.cadenceDays);
  const components: HealthComponent[] = [];
  let score = 100;

  for (const w of NC_WEIGHTS) {
    const n = input.openBySeverity[w.severity] ?? 0;
    if (n <= 0) continue;
    const delta = -w.weight * n;
    components.push({
      kind: `nc_open_${w.severity}`,
      label: (n === 1 ? w.labelOne : w.labelMany)(n),
      delta,
    });
    score += delta;
  }

  const excess = input.daysWithoutChecklist - cadenceDays;
  if (excess > 0) {
    const delta = Math.max(-30, -5 * excess);
    components.push({
      kind: "days_without_checklist",
      label: `Sem checklist há ${input.daysWithoutChecklist} dias (cadência: ${cadenceDays})`,
      delta,
    });
    score += delta;
  }

  if (input.lastResult === "rejected") {
    components.push({
      kind: "last_result_rejected",
      label: "Último checklist rejeitado",
      delta: -15,
    });
    score -= 15;
  }

  return { score: Math.min(100, Math.max(0, score)), components };
}
