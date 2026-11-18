import { Clock } from "lucide-react";
import { FillCard } from "../form-fill/layout";
import { bannerTitle, COMPLETED_TEXT } from "./logic";
import { formatCents, reaisToCents } from "./money";
import type { PublicAppointment, PublicState } from "./types";

const OUTCOME_LABEL = { compliant: "Conforme", non_compliant: "Não conforme", not_performed: "Não realizo" } as const;

/** Só consulta: o que a oficina propôs, com os valores que o sistema calculou. */
export function ProposalSummary({ appointments, quote }: { appointments: PublicAppointment[]; quote: PublicState["quote"] }) {
  return <FillCard className="mt-3">
    <h2 className="text-lg font-semibold">O que você enviou</h2>
    <ul className="mt-3 space-y-4">
      {appointments.map((appointment) => <li key={appointment.id}>
        <p className="text-base font-medium">{appointment.name}{appointment.outcome ? <span className="ml-2 text-sm font-normal text-muted-foreground">{OUTCOME_LABEL[appointment.outcome]}</span> : null}</p>
        {appointment.items.length > 0 ? <ul className="mt-1 space-y-1">{appointment.items.map((item) => <li key={item.id} className="flex items-start justify-between gap-3 text-base">
          <span className="min-w-0 break-words">{item.kind === "part" ? `${item.quantity} × ` : ""}{item.description}{item.brand ? ` (${item.brand})` : ""}</span>
          <span className="shrink-0 font-mono">{item.no_charge ? "Sem custo" : formatCents(reaisToCents(item.net_total))}</span>
        </li>)}</ul> : null}
      </li>)}
    </ul>
    {quote ? <dl className="mt-4 space-y-1 border-t pt-3 text-base">
      {quote.discount_percent > 0 ? <div className="flex justify-between gap-3"><dt>Desconto</dt><dd>{String(quote.discount_percent).replace(".", ",")}%</dd></div> : null}
      {quote.payment_term_days > 0 ? <div className="flex justify-between gap-3"><dt>Prazo de pagamento</dt><dd>{quote.payment_term_days} dias</dd></div> : null}
      <div className="flex justify-between gap-3 text-lg font-semibold"><dt>Total</dt><dd className="font-mono">{formatCents(reaisToCents(quote.net_total))}</dd></div>
    </dl> : null}
  </FillCard>;
}

/** Aguardando regulação do cliente (e complementar enviado): tela só de consulta. */
export function WaitingScreen({ state }: { state: PublicState }) {
  const banner = state.banner;
  return <>
    <FillCard className="text-center">
      <Clock className="mx-auto size-12 text-muted-foreground" aria-hidden="true" />
      <h2 role="status" className="mt-3 text-xl font-semibold leading-snug">{banner ? bannerTitle(banner) : "Aguardando regulação do cliente"}</h2>
      {banner?.text ? <p className="mt-2 text-base text-muted-foreground">{banner.text}</p> : <p className="mt-2 text-base text-muted-foreground">O cliente está analisando o orçamento. Esta página mostra a resposta quando ele decidir. Você pode fechá-la e voltar depois pelo mesmo link.</p>}
    </FillCard>
    <ProposalSummary appointments={state.appointments} quote={state.quote} />
  </>;
}

/** Depois de finalizar. */
export function DoneScreen({ state }: { state: PublicState }) {
  return <FillCard className="text-center">
    <h2 role="status" className="text-2xl font-semibold leading-snug">{state.finalization?.title || "Serviços finalizados com sucesso"}</h2>
    <p className="mx-auto mt-3 max-w-md text-base leading-relaxed text-muted-foreground">{state.finalization?.text || COMPLETED_TEXT}</p>
  </FillCard>;
}
