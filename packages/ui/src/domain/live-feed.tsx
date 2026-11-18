import { ClipboardCheck } from "lucide-react";
import { EmptyState } from "./empty-state";
import { StatusBadge, type DomainStatus } from "./status-badge";

export interface LiveFeedEvent {
  id: string;
  vehicle_plate: string;
  unit_name: string;
  inspector_name?: string | null;
  result: DomainStatus;
  completed_at: string;
}
interface LiveFeedProps { events: LiveFeedEvent[]; onOpen(id: string): void }

export function LiveFeed({ events, onOpen }: LiveFeedProps) {
  if (events.length === 0) return <EmptyState icon={ClipboardCheck} title="Nenhum checklist recente" description="Os checklists enviados aparecem aqui assim que chegam." />;
  return (
    <ul className="divide-y" aria-label="Últimos checklists realizados" aria-live="polite">
      {events.map((event) => (
        <li key={event.id} className="animate-feed-enter">
          <button type="button" className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 py-3 text-left first:pt-0 hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => onOpen(event.id)}>
            <time className="font-mono text-xs text-muted-foreground tabular-nums" dateTime={event.completed_at}>{new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(new Date(event.completed_at))}</time>
            <span className="w-28 truncate text-xs text-muted-foreground">{event.unit_name}</span>
            <span className="font-mono text-sm font-semibold tabular-nums">{event.vehicle_plate}</span>
            <StatusBadge status={event.result} />
            <span className="ml-auto hidden text-xs text-muted-foreground md:inline">{event.inspector_name ?? "Responsável não identificado"}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
