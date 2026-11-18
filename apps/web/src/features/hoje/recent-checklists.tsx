import { ClipboardCheck } from "lucide-react";
import { EmptyState, StatusBadge, type LiveFeedEvent } from "ui";

/** Checklists recentes (dados reais da API; vazio explica de onde eles vêm). */
export function RecentChecklists({ events, onOpen }: { events: LiveFeedEvent[]; onOpen(id: string): void }) {
  if (events.length === 0) {
    return <EmptyState icon={ClipboardCheck} title="Nenhum checklist recente" description="Os checklists enviados pelo app aparecem aqui." />;
  }
  const time = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return (
    <ul className="divide-y" aria-label="Checklists recentes" aria-live="polite">
      {events.map((event) => (
        <li key={event.id}>
          <button
            type="button"
            className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 py-3 text-left first:pt-0 hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring"
            onClick={() => onOpen(event.id)}
          >
            <time className="text-xs text-muted-foreground tabular-nums" dateTime={event.completed_at}>{time.format(new Date(event.completed_at))}</time>
            <span className="w-28 truncate text-xs text-muted-foreground">{event.unit_name}</span>
            <span className="font-mono text-sm font-semibold tabular-nums">{event.vehicle_plate}</span>
            <StatusBadge status={event.result} />
            <span className="ml-auto hidden text-xs text-muted-foreground md:inline">{event.inspector_name ?? "Vistoriador não identificado"}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
