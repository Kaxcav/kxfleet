/** Acompanhamento da execução e da finalização feitas pela oficina (só leitura). */
import { Badge } from "ui";
import type { WorkshopView } from "../../../lib/ops/workshop-api";
import { formatDateTime } from "../../shared/states";
import { AWAITING_CONCILIATION_LABEL, executionLabel, executionProgress, ITEM_KIND_LABELS } from "./os-workshop-logic";
import { FileLinks } from "./os-regulation";

export function ExecutionFollow({ view }: { view: WorkshopView }) {
  if (view.phase !== "execution" && view.phase !== "completed") return null;
  const progress = executionProgress(view);
  const rows = view.appointments.map((appointment) => ({ appointment, items: appointment.items.filter((item) => item.decision === "accepted") })).filter((row) => row.items.length > 0);
  const done = view.finalization;
  return <section aria-label="Execução e finalização" className="rounded-lg border p-4">
    <h3 className="text-sm font-semibold tracking-wide">EXECUÇÃO E FINALIZAÇÃO</h3>
    <p className="mt-2 text-sm" role="status">{executionLabel(progress)}</p>
    {rows.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Nenhum item aprovado.</p> : <ul className="mt-3 space-y-3">{rows.map(({ appointment, items }) => <li key={appointment.id} className="rounded-md border p-3">
      <strong className="text-sm">{appointment.name}</strong>
      <ul className="mt-2 space-y-2">{items.map((item) => <li key={item.id} className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant={item.executed ? "secondary" : "outline"}>{item.executed ? "Executado" : "Não executado"}</Badge>
        <span>{ITEM_KIND_LABELS[item.kind]}: {item.description}</span>
        {item.executed && item.executed_at ? <time className="text-xs text-muted-foreground" dateTime={item.executed_at}>{formatDateTime(item.executed_at)}</time> : null}
        {item.execution_evidence ? <FileLinks files={[item.execution_evidence]} label="Baixar foto" /> : null}
      </li>)}</ul>
    </li>)}</ul>}

    {done ? <div className="mt-4 space-y-3 border-t pt-3">
      <p className="flex flex-wrap items-center gap-2 text-sm"><strong>Finalizada em</strong> <time dateTime={done.finalized_at}>{formatDateTime(done.finalized_at)}</time>{view.awaiting_conciliation ? <Badge variant="outline">{AWAITING_CONCILIATION_LABEL}</Badge> : null}</p>
      <p className="text-sm">Responsável pela assinatura: {done.signer_name}</p>
      <p className="text-xs text-muted-foreground">{done.conciliate_now ? "A oficina pediu para conciliar agora." : "A oficina escolheu conciliar depois."}</p>
      <div><p className="text-xs font-medium text-muted-foreground">NOTAS FISCAIS DA OFICINA</p>
        <dl className="mt-1 space-y-2 text-sm">
          <div><dt>NF de Peças</dt><dd>{done.nf_parts.length > 0 ? <FileLinks files={done.nf_parts} /> : <span className="text-muted-foreground">Não anexada.</span>}</dd></div>
          <div><dt>NF de Serviços</dt><dd>{done.nf_services.length > 0 ? <FileLinks files={done.nf_services} /> : <span className="text-muted-foreground">Não anexada.</span>}</dd></div>
          <div><dt>Boleto</dt><dd>{done.boletos.length > 0 ? <FileLinks files={done.boletos} /> : <span className="text-muted-foreground">Não anexado.</span>}</dd></div>
        </dl></div>
      {done.signature ? <div><p className="text-xs font-medium text-muted-foreground">Assinatura do responsável</p>
        {done.signature.download_url ? <img src={done.signature.download_url} alt="Assinatura do responsável da oficina" referrerPolicy="no-referrer" className="mt-1 h-24 w-auto rounded-md border bg-white" /> : null}
        <div className="mt-1"><FileLinks files={[done.signature]} /></div></div> : null}
    </div> : null}
  </section>;
}
