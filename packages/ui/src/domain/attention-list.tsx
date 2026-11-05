import { Ban, ClipboardCheck, LockOpen, ShieldCheck, Wrench } from "lucide-react";
import { Button } from "../components/ui/button";
import { EmptyState } from "./empty-state";
import { StatusBadge, type DomainStatus } from "./status-badge";
import { VehicleChip, type VehicleKind } from "./vehicle-chip";

export type AttentionAction = "open_checklist" | "create_work_order" | "block" | "unblock";
export interface AttentionVehicle {
  id: string;
  plate: string;
  fleet_number?: string | null;
  kind: VehicleKind;
  status: DomainStatus;
}
export interface AttentionListItem {
  vehicle: AttentionVehicle;
  health_score: number;
  reason: string;
  actions: AttentionAction[];
}
interface AttentionListProps {
  items: AttentionListItem[];
  onAction(item: AttentionListItem, action: AttentionAction): void;
  pendingKey?: string;
}

const actionLabels: Record<AttentionAction, string> = {
  open_checklist: "Abrir checklist",
  create_work_order: "Criar OS",
  block: "Bloquear",
  unblock: "Desbloquear",
};
const actionIcons = { open_checklist: ClipboardCheck, create_work_order: Wrench, block: Ban, unblock: LockOpen };

export function AttentionList({ items, onAction, pendingKey }: AttentionListProps) {
  if (items.length === 0) return <EmptyState icon={ShieldCheck} title="Nenhum veículo precisa de atenção" description="Os veículos da unidade estão com health adequado e sem bloqueios." />;
  return (
    <ul className="divide-y" aria-label="Veículos que precisam de atenção">
      {items.map((item) => (
        <li key={item.vehicle.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 xl:flex-row xl:items-center">
          <div className="min-w-0 flex-1 border-l-2 border-status-critical pl-3">
            <div className="flex flex-wrap items-center gap-2">
              <VehicleChip plate={item.vehicle.plate} fleetNumber={item.vehicle.fleet_number} kind={item.vehicle.kind} />
              <StatusBadge status={item.vehicle.status} />
            </div>
            <p className="mt-2 text-sm"><span className="font-mono font-semibold tabular-nums">health {item.health_score}</span><span className="text-muted-foreground"> · {item.reason}</span></p>
          </div>
          <div className="flex flex-wrap gap-2">
            {item.actions.map((action) => {
              const Icon = actionIcons[action];
              const key = `${item.vehicle.id}:${action}`;
              return <Button key={action} size="sm" variant={action === "create_work_order" ? "default" : "outline"} disabled={pendingKey !== undefined} onClick={() => onAction(item, action)}><Icon aria-hidden="true" />{pendingKey === key ? "Processando…" : actionLabels[action]}</Button>;
            })}
          </div>
        </li>
      ))}
    </ul>
  );
}
