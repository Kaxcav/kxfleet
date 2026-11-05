import { cn } from "cn";

export interface HealthComponent {
  kind: string;
  label: string;
  delta: number;
}

export interface HealthScoreProps {
  score: number;
  components?: HealthComponent[];
  className?: string;
}

export function HealthScore({ score, components = [], className }: HealthScoreProps) {
  const normalized = Math.min(100, Math.max(0, Math.round(score)));
  const circumference = 2 * Math.PI * 44;
  const offset = circumference * (1 - normalized / 100);
  const intent = normalized < 60 ? "text-status-critical" : normalized < 80 ? "text-status-warn" : "text-status-ok";

  return (
    <div className={cn("flex flex-col gap-6 sm:flex-row sm:items-center", className)}>
      <div className={cn("relative size-32 shrink-0", intent)} role="img" aria-label={`Health score ${normalized} de 100`}>
        <svg className="size-32 -rotate-90" viewBox="0 0 104 104" aria-hidden="true">
          <circle cx="52" cy="52" r="44" fill="none" stroke="currentColor" strokeWidth="8" className="text-muted" />
          <circle cx="52" cy="52" r="44" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={offset} />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center font-mono text-3xl font-semibold tabular-nums">{normalized}</span>
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="font-medium">Saúde do veículo</h3>
        {components.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Nenhum componente de penalidade. O veículo está com sua saúde integral.</p>
        ) : (
          <ul className="mt-3 space-y-2" aria-label="Componentes do health score">
            {components.map((component) => (
              <li key={`${component.kind}-${component.label}`} className="flex items-center justify-between gap-4 text-sm">
                <span className="text-muted-foreground">{component.label}</span>
                <span className="font-mono tabular-nums text-status-fail">{component.delta}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
