import { QRCodeSVG } from "qrcode.react";
import { VehicleChip, type VehicleKind } from "./vehicle-chip";

export interface VehicleQrProps {
  qrCode: string;
  plate: string;
  fleetNumber?: string | null;
  kind: VehicleKind;
  size?: number;
  className?: string;
}

export function VehicleQr({ qrCode, plate, fleetNumber, kind, size = 180, className }: VehicleQrProps) {
  return (
    <figure className={className}>
      <div className="inline-flex flex-col items-center gap-4 rounded-lg border bg-card p-4">
        <QRCodeSVG value={qrCode} size={size} level="M" marginSize={2} fgColor="var(--foreground)" bgColor="var(--card)" title={`QR do veículo ${plate}`} />
        <VehicleChip plate={plate} fleetNumber={fleetNumber} kind={kind} />
        <figcaption className="max-w-56 text-center text-xs text-muted-foreground">Aponte a câmera para identificar este veículo no aplicativo.</figcaption>
      </div>
    </figure>
  );
}
