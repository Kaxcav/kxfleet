import type { ReactNode } from "react";
import { AlertCircle, Clock3, RefreshCw } from "lucide-react";
import { Button, EmptyState, Skeleton } from "ui";
import { friendlyError } from "./errors";
import { MISSING_VALUE } from "./labels";

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><h1 className="text-2xl font-semibold tracking-tight">{title}</h1>{description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}</div>{actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}</div>;
}

export function PageSkeleton({ cards = 4 }: { cards?: number }) {
  return <div aria-label="Carregando dados" className="space-y-6"><Skeleton className="h-16 w-full" /><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{Array.from({ length: cards }, (_, index) => <Skeleton key={index} className="h-40" />)}</div><Skeleton className="h-80 w-full" /></div>;
}

export function WidgetSkeleton() { return <div className="rounded-lg border bg-card p-6" aria-label="Carregando gráfico"><Skeleton className="h-5 w-40" /><Skeleton className="mt-6 h-52 w-full" /></div>; }

/** Estado de erro: a frase vem de friendlyError (nunca o texto cru do servidor). */
export function ErrorState({ error, onRetry, title = "Não foi possível carregar os dados" }: { error: unknown; onRetry(): void; title?: string }) {
  return <EmptyState icon={AlertCircle} title={title} description={friendlyError(error)} action={<Button onClick={onRetry}><RefreshCw aria-hidden="true" />Tentar novamente</Button>} />;
}

/** Tempo decorrido em palavras: "há 5 min", "há 2 h 36 min", "há 3 dias". Nunca em segundos. */
export function elapsedLabel(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 === 0 ? `há ${hours} h` : `há ${hours} h ${minutes % 60} min`;
  const days = Math.floor(hours / 24);
  return `há ${days} ${days === 1 ? "dia" : "dias"}`;
}

/**
 * Há quanto tempo os dados da empresa mudaram pela última vez. Informa, não alarma: uma empresa
 * sem movimento não está com dados errados, só não teve nada novo.
 */
export function FreshnessWarning({ seconds }: { seconds: number }) {
  if (seconds <= 60) return null;
  return <p className="mb-4 flex items-center gap-2 text-sm text-muted-foreground" role="status"><Clock3 className="size-4 shrink-0" aria-hidden="true" />Última mudança nos dados {elapsedLabel(seconds)}. A tela se renova sozinha quando houver informação nova.</p>;
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return MISSING_VALUE;
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
}
export function formatDate(value: string): string { return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`)); }
export function formatNumber(value: number): string { return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value); }
