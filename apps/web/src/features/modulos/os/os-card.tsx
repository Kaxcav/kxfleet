/** Parte de cima do cartão do quadro, com os rótulos que o colaborador já conhece. */
import { Badge, Button } from "ui";
import type { KanbanCard } from "../../../lib/ops-api";
import { formatDateTime } from "../../shared/states";
import { appointmentCountLabel, cardMarks, cardOrderId, criticalityLabel, KIND_LABELS } from "./os-logic";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="flex justify-between gap-2"><dt className="text-muted-foreground">{label}</dt><dd className="text-right">{children}</dd></div>;
}

export function OsCardSummary({ card, onDetail }: { card: KanbanCard; onDetail(orderId: string): void }) {
  const orderId = cardOrderId(card);
  const marks = cardMarks(card);
  const urgent = card.criticality === "urgent" || card.criticality === "high";
  return <>
    <div className="flex flex-wrap items-center gap-2">
      {card.kind ? <Badge variant={card.kind === "corrective" ? "destructive" : "secondary"}>{KIND_LABELS[card.kind]}</Badge> : null}
      {marks.map((mark) => <Badge key={mark.key} variant={mark.key === "app" ? "outline" : "destructive"} title={mark.title}>{mark.label}</Badge>)}
      {card.sla_breached ? <Badge variant="destructive">Atrasado</Badge> : null}
    </div>
    <h5 className="mt-3 text-sm font-semibold leading-5">{card.title}</h5>
    {!orderId ? <p className="mt-2 text-xs leading-5 text-muted-foreground">{card.description}</p> : null}
    <dl className="mt-3 space-y-1 text-xs">
      <Row label="Placa"><span className="font-mono font-medium">{card.vehicle_plate}</span></Row>
      {card.work_order_id ? <Row label="OS #"><span className="font-mono">{card.work_order_id}</span></Row> : null}
      <Row label="Filial">{card.unit_name}</Row>
      {card.workshop_name ? <Row label="Oficina">{card.workshop_name}</Row> : null}
      {orderId ? <>
        <Row label="Responsável">{card.assignee_name || "Não definido"}</Row>
        <Row label="Executor">{card.executor_name || "Não definido"}</Row>
        <Row label="Criticidade"><span className={urgent ? "font-medium text-status-fail" : ""}>{criticalityLabel(card.criticality)}</span></Row>
        <Row label="Apontamentos">{appointmentCountLabel(card.appointments_open, card.appointments_total)}</Row>
      </> : null}
      {card.sla_due_at ? <Row label="Prazo limite"><time dateTime={card.sla_due_at}>{formatDateTime(card.sla_due_at)}</time></Row> : null}
    </dl>
    {card.tags.length > 0 ? <div className="mt-3 flex flex-wrap gap-1">{card.tags.map((tag) => <Badge key={tag} variant="outline">{tag}</Badge>)}</div> : null}
    {orderId ? <Button size="sm" variant="outline" className="mt-3 w-full" onClick={() => onDetail(orderId)}>Detalhar O.S</Button> : null}
  </>;
}
