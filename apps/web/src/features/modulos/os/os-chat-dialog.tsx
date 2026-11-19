/** Diálogo de conversa aberto pelo botão "Conversa (N)" do cartão da O.S. em Serviços. */
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Skeleton } from "ui";
import type { ServiceOrderItem } from "../../../lib/ops-api";
import { ErrorState } from "../../shared/states";
import { useOsAccess } from "./os-data";
import { WorkshopChat } from "./os-workshop-chat";
import { useStoreWorkshopView, useWorkshopView } from "./os-workshop-data";

export interface OsChatDialogProps {
  order: ServiceOrderItem | undefined;
  onClose(): void;
  onOpenDetail(orderId: string): void;
}

export function OsChatDialog({ order, onClose, onOpenDetail }: OsChatDialogProps) {
  return (
    <Dialog open={Boolean(order)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{order ? `Conversa da O.S. ${order.code}` : "Conversa da O.S."}</DialogTitle>
          <DialogDescription>
            {order
              ? `${order.vehicle_plate} · ${order.title} — envie mensagens internas para a equipe ou converse com a oficina pelo link.`
              : "Mensagens trocadas com a equipe e com a oficina."}
          </DialogDescription>
        </DialogHeader>
        {order ? (
          <OsChatDialogBody
            key={order.id}
            order={order}
            onOpenDetail={() => {
              const targetId = order.id;
              onClose();
              onOpenDetail(targetId);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function OsChatDialogBody({ order, onOpenDetail }: { order: ServiceOrderItem; onOpenDetail(): void }) {
  const { canOperate } = useOsAccess();
  const query = useWorkshopView(order.id);
  const { refresh } = useStoreWorkshopView(order.id);

  if (query.isPending) {
    return (
      <div className="space-y-3" role="status" aria-label="Carregando conversa">
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-28 w-full" />
      </div>
    );
  }
  if (query.error) {
    return <ErrorState title="Não foi possível carregar a conversa da O.S." error={query.error} onRetry={() => void query.refetch()} />;
  }

  const view = query.data;
  const hasWorkshopLink = Boolean(view.has_flow || view.link.current);

  return (
    <WorkshopChat
      showHeading={false}
      orderId={order.id}
      messages={view.chat}
      canOperate={canOperate}
      hasWorkshopLink={hasWorkshopLink}
      cancelled={order.step === "cancelled"}
      onSent={refresh}
      onOpenDetail={onOpenDetail}
    />
  );
}
