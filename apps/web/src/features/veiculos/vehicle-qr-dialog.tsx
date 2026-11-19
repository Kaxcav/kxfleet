import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { Printer, RefreshCw } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  VehicleQr,
} from "ui";
import { bootstrapQueryOptions } from "../../lib/auth";
import { useBusinessContext, type Schema } from "../shared/api";
import { notify } from "../shared/notify";
import {
  applyRotatedVehicleToCache,
  canRotateVehicleQr,
  QR_ROTATE_BUTTON_LABEL,
  QR_ROTATE_CONFIRM_DESCRIPTION,
  QR_ROTATED_ALERT_TITLE,
  qrRotateConfirmTitle,
  qrRotatedAlertDescription,
  qrRotateErrorMessage,
  qrRotateSuccessMessage,
  rotateVehicleQr,
} from "./vehicle-qr-rotate";

export interface VehicleQrDialogProps {
  vehicle: Schema["Vehicle"];
  open: boolean;
  onOpenChange(open: boolean): void;
  /** Quando aberto logo após trocar o QR na ficha, destaca que a etiqueta nova precisa ser impressa. */
  justRotated?: boolean;
  onRotated?(vehicle: Schema["Vehicle"]): void;
}

interface VehicleQrDialogBodyProps {
  vehicle: Schema["Vehicle"];
  justRotated?: boolean;
  onOpenChange(open: boolean): void;
  onRotated?(vehicle: Schema["Vehicle"]): void;
  onBusyChange(busy: boolean): void;
}

function VehicleQrDialogBody({
  vehicle,
  justRotated,
  onOpenChange,
  onRotated,
  onBusyChange,
}: VehicleQrDialogBodyProps) {
  const search = useSearch({ strict: false });
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const bootstrap = useQuery(bootstrapQueryOptions(search.tenant));
  const [rotatedVehicle, setRotatedVehicle] = useState<Schema["Vehicle"]>();
  const [confirming, setConfirming] = useState(false);
  const [localJustRotated, setLocalJustRotated] = useState(false);
  const rotatingRef = useRef(false);

  const displayVehicle = rotatedVehicle?.id === vehicle.id ? rotatedVehicle : vehicle;
  const canRotate = canRotateVehicleQr(bootstrap.data, displayVehicle);
  const showRotatedNotice = Boolean(justRotated) || localJustRotated;

  const rotateMutation = useMutation({
    mutationFn: () => rotateVehicleQr(displayVehicle.id),
    onSuccess: (updated) => {
      setRotatedVehicle(updated);
      setConfirming(false);
      setLocalJustRotated(true);
      applyRotatedVehicleToCache(queryClient, tenantId, updated);
      notify.success(qrRotateSuccessMessage(updated.plate));
      onRotated?.(updated);
    },
    onError: (error) => notify.errorText(qrRotateErrorMessage(error)),
    onSettled: () => {
      rotatingRef.current = false;
      onBusyChange(false);
    },
  });

  const handleConfirmRotate = () => {
    if (rotatingRef.current || rotateMutation.isPending) return;
    rotatingRef.current = true;
    onBusyChange(true);
    rotateMutation.mutate();
  };

  if (confirming) {
    return (
      <>
        <DialogHeader className="print-hidden">
          <DialogTitle>{qrRotateConfirmTitle(displayVehicle.plate)}</DialogTitle>
          <DialogDescription>{QR_ROTATE_CONFIRM_DESCRIPTION}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="print-hidden">
          <Button
            type="button"
            variant="outline"
            disabled={rotateMutation.isPending}
            onClick={() => setConfirming(false)}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={rotateMutation.isPending}
            onClick={handleConfirmRotate}
          >
            {rotateMutation.isPending ? "Aguarde…" : QR_ROTATE_BUTTON_LABEL}
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <DialogHeader className="print-hidden">
        <DialogTitle>Imprimir QR do ativo</DialogTitle>
        <DialogDescription>
          {showRotatedNotice
            ? "Código QR atualizado. Imprima a etiqueta nova e substitua o adesivo colado no ativo."
            : "Confira a identificação e imprima o código para fixar no ativo."}
        </DialogDescription>
      </DialogHeader>
      {showRotatedNotice ? (
        <Alert className="print-hidden" role="status">
          <Printer aria-hidden="true" />
          <AlertTitle>{QR_ROTATED_ALERT_TITLE}</AlertTitle>
          <AlertDescription>{qrRotatedAlertDescription(displayVehicle.plate)}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-col items-center gap-2 py-4">
        <VehicleQr
          qrCode={displayVehicle.qr_code}
          plate={displayVehicle.plate}
          fleetNumber={displayVehicle.fleet_number}
          kind={displayVehicle.kind}
          size={240}
        />
        <p className="print-hidden text-center text-xs text-muted-foreground">
          Código da etiqueta: <span className="font-mono">{displayVehicle.qr_code}</span>
        </p>
      </div>
      <DialogFooter className="print-hidden sm:flex-wrap">
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
          Fechar
        </Button>
        {canRotate ? (
          <Button type="button" variant="outline" onClick={() => setConfirming(true)}>
            <RefreshCw aria-hidden="true" />
            {QR_ROTATE_BUTTON_LABEL}
          </Button>
        ) : null}
        <Button type="button" onClick={() => window.print()}>
          <Printer aria-hidden="true" />
          {showRotatedNotice ? "Imprimir etiqueta nova" : "Imprimir QR"}
        </Button>
      </DialogFooter>
    </>
  );
}

export function VehicleQrDialog({
  vehicle,
  open,
  onOpenChange,
  justRotated,
  onRotated,
}: VehicleQrDialogProps) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next); }}>
      <DialogContent className="vehicle-qr-print sm:max-w-lg" showCloseButton={!busy}>
        <VehicleQrDialogBody
          key={`${vehicle.id}-${open ? "open" : "closed"}`}
          vehicle={vehicle}
          justRotated={justRotated}
          onOpenChange={onOpenChange}
          onRotated={onRotated}
          onBusyChange={setBusy}
        />
      </DialogContent>
    </Dialog>
  );
}
