import type { LucideIcon } from "lucide-react";
import {
  AlertOctagon,
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Circle,
  CircleDashed,
  Clock3,
  Info,
  Wrench,
  XCircle,
} from "lucide-react";
import { cn } from "cn";

export type DomainStatus =
  | "ok" | "nok" | "na" | "approved" | "approved_with_restrictions" | "rejected"
  | "active" | "blocked" | "maintenance" | "inactive"
  | "open" | "in_progress" | "resolved" | "dismissed" | "done" | "cancelled"
  | "triggered" | "acknowledged" | "low" | "medium" | "high"
  | "critical" | "warn" | "fail" | "neutral";

interface StatusPresentation {
  label: string;
  icon: LucideIcon;
  className: string;
}

const presentations: Record<DomainStatus, StatusPresentation> = {
  ok: { label: "OK", icon: CheckCircle2, className: "bg-status-ok/12 text-status-ok" },
  nok: { label: "Não OK", icon: XCircle, className: "bg-status-fail/8 text-status-fail" },
  na: { label: "N/A", icon: CircleDashed, className: "bg-muted text-muted-foreground" },
  approved: { label: "Aprovado", icon: CheckCircle2, className: "bg-status-ok/12 text-status-ok" },
  approved_with_restrictions: { label: "Aprovado com restrições", icon: AlertTriangle, className: "bg-status-warn/15 text-status-warn" },
  rejected: { label: "Reprovado", icon: XCircle, className: "bg-status-fail/8 text-status-fail" },
  active: { label: "Ativo", icon: CheckCircle2, className: "bg-status-ok/12 text-status-ok" },
  blocked: { label: "Bloqueado", icon: Ban, className: "bg-status-critical/8 text-status-critical dark:bg-status-fail/8 dark:text-status-fail" },
  maintenance: { label: "Em manutenção", icon: Wrench, className: "bg-status-warn/15 text-status-warn" },
  inactive: { label: "Inativo", icon: CircleDashed, className: "bg-muted text-muted-foreground" },
  open: { label: "Aberta", icon: AlertTriangle, className: "bg-status-fail/8 text-status-fail" },
  in_progress: { label: "Em andamento", icon: Clock3, className: "bg-primary/12 text-primary" },
  resolved: { label: "Resolvida", icon: Check, className: "bg-status-ok/12 text-status-ok" },
  dismissed: { label: "Descartada", icon: CircleDashed, className: "bg-muted text-muted-foreground" },
  done: { label: "Concluída", icon: Check, className: "bg-status-ok/12 text-status-ok" },
  cancelled: { label: "Cancelada", icon: CircleDashed, className: "bg-muted text-muted-foreground" },
  triggered: { label: "Aberto", icon: AlertOctagon, className: "bg-status-critical/8 text-status-critical dark:bg-status-fail/8 dark:text-status-fail" },
  acknowledged: { label: "Visto", icon: Check, className: "bg-primary/12 text-primary" },
  low: { label: "Baixa", icon: Info, className: "bg-muted text-muted-foreground" },
  medium: { label: "Média", icon: AlertTriangle, className: "bg-status-warn/15 text-status-warn" },
  high: { label: "Alta", icon: AlertTriangle, className: "bg-status-fail/8 text-status-fail" },
  critical: { label: "Crítica", icon: AlertOctagon, className: "bg-status-critical/8 text-status-critical dark:bg-status-fail/8 dark:text-status-fail" },
  warn: { label: "Atenção", icon: AlertTriangle, className: "bg-status-warn/15 text-status-warn" },
  fail: { label: "Falha", icon: XCircle, className: "bg-status-fail/8 text-status-fail" },
  neutral: { label: "Sem situação", icon: Circle, className: "bg-muted text-muted-foreground" },
};

/** Rótulo em português de cada situação (fonte única, usada também nos testes). */
export const STATUS_LABELS: Record<DomainStatus, string> = Object.fromEntries(
  Object.entries(presentations).map(([key, value]) => [key, value.label]),
) as Record<DomainStatus, string>;

/**
 * `label` (opcional) troca o texto quando a mesma situação se escreve diferente conforme o objeto
 * (ex.: alerta "Resolvido" no masculino, não conformidade "Resolvida").
 */
export function StatusBadge({ status, label, className }: { status: DomainStatus; label?: string; className?: string }) {
  const presentation = presentations[status] ?? presentations.neutral;
  const Icon = presentation.icon;
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-medium", presentation.className, className)}>
      <Icon className="size-3.5" aria-hidden="true" />
      {label ?? presentation.label}
    </span>
  );
}
