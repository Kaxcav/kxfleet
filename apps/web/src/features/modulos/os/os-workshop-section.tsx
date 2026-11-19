/** Tudo da oficina externa e conversa no detalhe da O.S.: fase, direcionamento, regulação, execução, conversa e avaliação. */
import { Badge, Skeleton } from "ui";
import type { ServiceOrderItem } from "../../../lib/ops-api";
import { ErrorState } from "../../shared/states";
import { useOsAccess } from "./os-data";
import { orderIsClosed } from "./os-logic";
import { RegulationBlock } from "./os-regulation";
import { useStoreWorkshopView, useWorkshopView } from "./os-workshop-data";
import { WorkshopChat } from "./os-workshop-chat";
import { WorkshopFeedback } from "./os-workshop-feedback";
import { ExecutionFollow } from "./os-workshop-follow";
import { WorkshopLinkBlock } from "./os-workshop-link";
import { AWAITING_CONCILIATION_LABEL, workshopPhaseLabel } from "./os-workshop-logic";

export function WorkshopSection({ order }: { order: ServiceOrderItem }) {
  const { canOperate } = useOsAccess();
  const query = useWorkshopView(order.id);
  const { store, refresh } = useStoreWorkshopView(order.id);
  const cancelled = order.step === "cancelled";
  const closed = orderIsClosed(order);
  if (query.isPending) return <div className="space-y-2" role="status" aria-label="Carregando a oficina"><Skeleton className="h-6 w-56" /><Skeleton className="h-24 w-full" /></div>;
  if (query.error) return <ErrorState title="Não foi possível carregar a oficina desta O.S." error={query.error} onRetry={() => void query.refetch()} />;
  const view = query.data;
  const hasWorkshopLink = Boolean(view.has_flow || view.link.current);
  const showChat = view.has_flow || view.chat.length > 0 || (canOperate && !closed);
  if (cancelled && !showChat) return null;
  if (!view.has_flow && closed && !showChat) return null;
  return <div className="space-y-4">
    {!cancelled && view.has_flow ? <section aria-label="Fase da O.S. externa" className="flex flex-wrap items-center gap-2">
      <h3 className="text-sm font-semibold tracking-wide">O.S. EXTERNA</h3>
      <Badge variant="secondary">{view.phase_label || workshopPhaseLabel(view.phase)}</Badge>
      {view.awaiting_conciliation ? <Badge variant="outline">{AWAITING_CONCILIATION_LABEL}</Badge> : null}
      {view.workshop_name ? <span className="text-sm text-muted-foreground">{view.workshop_name}</span> : null}
    </section> : null}
    {!cancelled && (!closed || view.has_flow) ? <WorkshopLinkBlock order={order} state={view.link} canOperate={canOperate} onChanged={refresh} /> : null}
    {!cancelled && view.has_flow ? <>
      <RegulationBlock view={view} canOperate={canOperate} onView={store} onRefresh={refresh} />
      <ExecutionFollow view={view} />
      <WorkshopFeedback key={view.feedback?.created_at ?? "none"} view={view} canOperate={canOperate} onSaved={refresh} />
    </> : null}
    {showChat ? (
      <WorkshopChat
        orderId={order.id}
        messages={view.chat}
        canOperate={canOperate}
        hasWorkshopLink={hasWorkshopLink}
        cancelled={cancelled}
        onSent={refresh}
      />
    ) : null}
  </div>;
}
