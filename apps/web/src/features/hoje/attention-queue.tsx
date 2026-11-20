import { useState } from "react";
import { Ban, ClipboardCheck, LockOpen, ShieldCheck, Wrench } from "lucide-react";
import { Button, EmptyState, StatusBadge, VehicleChip, type AttentionAction, type AttentionListItem } from "ui";
import { ConfirmDialog } from "../shared/confirm-dialog";

const ACTION_LABELS: Record<AttentionAction, string> = {
  open_checklist: "Abrir checklist",
  create_work_order: "Criar O.S.",
  block: "Bloquear",
  unblock: "Liberar",
};
const ACTION_ICONS = { open_checklist: ClipboardCheck, create_work_order: Wrench, block: Ban, unblock: LockOpen };

export interface AttentionQueueItem extends AttentionListItem {
  open_nc_checklist_id?: string | null;
}

interface PendingConfirm { item: AttentionQueueItem; action: "create_work_order" | "block" | "unblock" }

interface AttentionQueueProps {
  items: AttentionQueueItem[];
  /** Chamada só depois da confirmação (e direto para "Abrir checklist"). */
  onAction(item: AttentionQueueItem, action: AttentionAction, reason?: string): void;
  pendingKey?: string;
}

function confirmCopy({ item, action }: PendingConfirm): { title: string; description: string; confirmLabel: string } {
  const plate = item.vehicle.plate;
  if (action === "block") {
    return { title: `Bloquear a placa ${plate}?`, description: "Ela não poderá sair até ser liberada. Confira o motivo antes de confirmar.", confirmLabel: "Bloquear ativo" };
  }
  if (action === "unblock") {
    return { title: `Liberar a placa ${plate}?`, description: "Ela volta a poder sair para viagem.", confirmLabel: "Liberar ativo" };
  }
  return { title: `Criar ordem de serviço para ${plate}?`, description: "Será aberta uma Ordem de Serviço (O.S.) a partir da não conformidade aberta deste ativo.", confirmLabel: "Criar O.S." };
}

/** Ativos que precisam de ação agora. Bloquear, liberar e criar O.S. pedem confirmação. */
export function AttentionQueue({ items, onAction, pendingKey }: AttentionQueueProps) {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  if (items.length === 0) {
    return <EmptyState icon={ShieldCheck} title="Nenhum ativo precisa de ação agora" description="Todos estão com checklist em dia e sem bloqueio." />;
  }
  const copy = pending ? confirmCopy(pending) : null;
  return (
    <>
      <ul className="divide-y" aria-label="Ativos que precisam de ação agora">
        {items.map((item) => (
          <li key={item.vehicle.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 xl:flex-row xl:items-center">
            <div className="min-w-0 flex-1 border-l-2 border-status-critical pl-3">
              <div className="flex flex-wrap items-center gap-2">
                <VehicleChip plate={item.vehicle.plate} fleetNumber={item.vehicle.fleet_number} kind={item.vehicle.kind} />
                <StatusBadge status={item.vehicle.status} />
              </div>
              <p className="mt-2 text-sm">
                <span className="font-semibold tabular-nums">Saúde do ativo: {item.health_score}</span>
                <span className="text-muted-foreground"> · {item.reason}</span>
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {item.actions.map((action) => {
                const Icon = ACTION_ICONS[action];
                const key = `${item.vehicle.id}:${action}`;
                return (
                  <Button
                    key={action}
                    size="sm"
                    variant={action === "create_work_order" ? "default" : "outline"}
                    disabled={pendingKey !== undefined}
                    onClick={() => (action === "open_checklist" ? onAction(item, action) : setPending({ item, action }))}
                  >
                    <Icon aria-hidden="true" />
                    {pendingKey === key ? "Processando…" : ACTION_LABELS[action]}
                  </Button>
                );
              })}
            </div>
          </li>
        ))}
      </ul>
      {pending && copy ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => { if (!open) setPending(null); }}
          title={copy.title}
          description={copy.description}
          confirmLabel={copy.confirmLabel}
          variant={pending.action === "block" ? "reason" : "simple"}
          tone={pending.action === "block" ? "danger" : "default"}
          reasonLabel="Motivo do bloqueio"
          initialReason={pending.action === "block" ? pending.item.reason : ""}
          onConfirm={(reason) => {
            onAction(pending.item, pending.action, reason);
            setPending(null);
          }}
        />
      ) : null}
    </>
  );
}
