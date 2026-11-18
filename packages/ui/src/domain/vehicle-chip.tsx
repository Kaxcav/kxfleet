import { Truck } from "lucide-react";
import { cn } from "cn";

export type VehicleKind = "tractor" | "trailer" | "truck" | "van" | "utility" | "other";

const kindLabels: Record<VehicleKind, string> = {
  tractor: "Cavalo",
  trailer: "Carreta",
  truck: "Caminhão",
  van: "Van",
  utility: "Utilitário",
  other: "Outro",
};

export interface VehicleChipProps {
  plate: string;
  fleetNumber?: string | null;
  kind: VehicleKind;
  className?: string;
}

export function VehicleChip({ plate, fleetNumber, kind, className }: VehicleChipProps) {
  return (
    <span className={cn("inline-flex items-center gap-2 rounded-md border bg-card px-2.5 py-1.5", className)}>
      <Truck className="size-4 text-muted-foreground" aria-hidden="true" />
      <span className="font-mono text-sm font-semibold tracking-wide tabular-nums">{plate}</span>
      <span className="text-xs text-muted-foreground">{kindLabels[kind] ?? kindLabels.other}{fleetNumber ? ` · Frota ${fleetNumber}` : ""}</span>
    </span>
  );
}
