import { Printer } from "lucide-react";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, VehicleQr } from "ui";
import type { Schema } from "../shared/api";

export function VehicleQrDialog({ vehicle, open, onOpenChange }: { vehicle: Schema["Vehicle"]; open: boolean; onOpenChange(open: boolean): void }) {
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="vehicle-qr-print sm:max-w-md"><DialogHeader className="print-hidden"><DialogTitle>Imprimir QR do veículo</DialogTitle><DialogDescription>Confira a identificação e imprima o código para fixar no veículo.</DialogDescription></DialogHeader><div className="flex justify-center py-4"><VehicleQr qrCode={vehicle.qr_code} plate={vehicle.plate} fleetNumber={vehicle.fleet_number} kind={vehicle.kind} size={240} /></div><DialogFooter className="print-hidden"><Button variant="outline" onClick={() => onOpenChange(false)}>Fechar</Button><Button onClick={() => window.print()}><Printer aria-hidden="true" />Imprimir QR</Button></DialogFooter></DialogContent></Dialog>;
}
