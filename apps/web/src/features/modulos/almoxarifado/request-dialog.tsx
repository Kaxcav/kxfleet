import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge, Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "ui";
import { stockApi, type StockRequest } from "../../../lib/ops/stock-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { ErrorState, formatDateTime } from "../../shared/states";
import { plural } from "../../shared/labels";
import { MovementFilesCell, MovementFilesField, uploadFilesToMovements } from "./movement-files-field";
import { assetInfoText, availableSteps, badgeTone, clampQuantity, itemsWithStatus, itemStatusTone, movementLabel, formatDelta, reconcileDefaults, reconcileSummary, REQUEST_KIND_LABELS } from "./stock-logic";
import { useStockKeys } from "./stock-queries";

type Step = "separate" | "deliver" | "send" | "receive";

interface Props {
  request: StockRequest;
  canOperate: boolean;
  onClose(): void;
}

/** Detalhe de uma solicitação: situação de cada peça e o passo seguinte. */
export function RequestDialog({ request, canOperate, onClose }: Props) {
  const keys = useStockKeys();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string[]>([]);
  const [returned, setReturned] = useState<Record<string, number>>(() => reconcileDefaults(request));
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const [confirm, setConfirm] = useState<Step | "reconcile" | "cancel" | null>(null);
  const steps = availableSteps(request);

  const history = useQuery({ queryKey: [...keys.history, "request", request.id], queryFn: () => stockApi.movements({ requestId: request.id, limit: 100 }) });

  const runWithFiles = async (action: () => Promise<StockRequest>): Promise<{ next: StockRequest; filesFailed: boolean }> => {
    const next = await action();
    let filesFailed = false;
    if (queuedFiles.length > 0 && (next.last_movement_ids?.length ?? 0) > 0) {
      try {
        await uploadFilesToMovements(next.last_movement_ids ?? [], queuedFiles);
      } catch {
        filesFailed = true;
      }
    }
    return { next, filesFailed };
  };

  const apply = (next: StockRequest, filesFailed = false) => {
    // atualiza o quadro na hora; a recarga confirma depois
    queryClient.setQueryData<{ requests: StockRequest[] }>(keys.kanban, (cur) => cur ? { requests: cur.requests.map((x) => x.id === next.id ? next : x) } : cur);
    setSelected([]);
    setReturned(reconcileDefaults(next));
    setQueuedFiles([]);
    setConfirm(null);
    if (filesFailed) {
      notify.error(new Error("anexos"), "A movimentação foi registrada, mas os anexos não foram enviados. Anexe abaixo em O que já foi registrado.");
    }
    void keys.refreshAll();
  };
  const fail = (fallback: string) => (error: unknown) => { setConfirm(null); notify.error(error, fallback); void keys.refreshAll(); };

  const triage = useMutation({
    mutationFn: () => runWithFiles(() => stockApi.triage(request.id)),
    onSuccess: ({ next, filesFailed }) => { apply(next, filesFailed); notify.success("Triagem feita: as peças com saldo ficaram reservadas."); },
    onError: fail("Não foi possível fazer a triagem."),
  });
  const stepMutation = useMutation({
    mutationFn: ({ step, ids }: { step: Step; ids: string[] }) => runWithFiles(() => stockApi[step](request.id, ids)),
    onSuccess: ({ next, filesFailed }, { step }) => { apply(next, filesFailed); notify.success(STEP_DONE[step]); },
    onError: fail("Não foi possível concluir o passo."),
  });
  const reconcile = useMutation({
    mutationFn: () => runWithFiles(() => stockApi.reconcile(request.id, itemsWithStatus(request, "delivered").map((item) => ({ item_id: item.id, returned_qty: clampQuantity(returned[item.id] ?? 0, item.qty_delivered) })))),
    onSuccess: ({ next, filesFailed }) => { apply(next, filesFailed); notify.success("Conciliação confirmada: o que voltou retornou ao saldo."); },
    onError: fail("Não foi possível confirmar o estorno."),
  });
  const cancel = useMutation({
    mutationFn: () => stockApi.cancel(request.id),
    onSuccess: (r) => { apply(r); notify.success("Solicitação cancelada. As reservas foram liberadas."); },
    onError: fail("Não foi possível cancelar a solicitação."),
  });

  const stepStatus = { separate: "separating", deliver: "dispatched", send: "separating", receive: "dispatched" } as const;
  const selectable = (status: string) => (Object.values(stepStatus) as string[]).includes(status);
  const toggle = (id: string, on: boolean) => setSelected((cur) => on ? Array.from(new Set([...cur, id])) : cur.filter((x) => x !== id));
  const idsFor = (step: Step) => request.items.filter((item) => selected.includes(item.id) && item.status === stepStatus[step]).map((item) => item.id);
  const busy = triage.isPending || stepMutation.isPending || reconcile.isPending || cancel.isPending;
  const summary = reconcileSummary(request, returned);
  const closed = request.stage === "done" || request.stage === "cancelled";

  const stepButton = (step: Step, label: string, enabled: boolean) => {
    if (!enabled) return null;
    const n = idsFor(step).length;
    return <Button key={step} disabled={busy || n === 0} onClick={() => setConfirm(step)}>{label} ({n})</Button>;
  };

  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle>{request.code} · {REQUEST_KIND_LABELS[request.kind]}</DialogTitle>
        <DialogDescription>
          {request.kind === "service_order"
            ? <>O.S. {request.service_order_code}{request.vehicle_plate ? ` · placa ${request.vehicle_plate}` : ""} · separa em {request.unit_name}</>
            : <>De {request.unit_name} para {request.dest_unit_name}</>}
          {" · "}aberta {formatDateTime(request.created_at)}{request.created_by_name ? ` por ${request.created_by_name}` : ""}
        </DialogDescription>
      </DialogHeader>
      {request.kind === "service_order" && assetInfoText(request) ? <p className="text-sm text-muted-foreground">Ativo: {assetInfoText(request)}</p> : null}
      {request.stage === "cancelled" ? <p className="text-sm text-muted-foreground">Esta solicitação foi cancelada.</p> : null}
      {request.badges.length > 0 ? <div className="flex flex-wrap gap-2">{request.badges.map((b) => <Badge key={b.label} variant={badgeTone(b.severity)}>{b.label}</Badge>)}</div> : null}
      {request.notes ? <p className="text-sm">{request.notes}</p> : null}

      <Table>
        <TableHeader><TableRow><TableHead className="w-10"><span className="sr-only">Marcar</span></TableHead><TableHead>Peça</TableHead><TableHead>Pedida</TableHead><TableHead>Situação</TableHead></TableRow></TableHeader>
        <TableBody>{request.items.map((item) => <TableRow key={item.id}>
          <TableCell>{canOperate && selectable(item.status) && !closed ? <Checkbox aria-label={`Marcar ${item.name}`} checked={selected.includes(item.id)} onCheckedChange={(c) => toggle(item.id, c === true)} /> : null}</TableCell>
          <TableCell><strong>{item.name}</strong><span className="block font-mono text-xs text-muted-foreground">{item.sku}</span></TableCell>
          <TableCell className="font-mono tabular-nums">{item.quantity} un.{item.qty_delivered > 0 ? <span className="block text-xs text-muted-foreground">{item.qty_delivered} {request.kind === "transfer" ? "enviada(s)" : "entregue(s)"}{item.qty_returned > 0 ? `, ${item.qty_returned} devolvida(s)` : ""}</span> : null}</TableCell>
          <TableCell><Badge variant={itemStatusTone(item.status)}>{item.status_label}</Badge>{item.status === "unavailable" ? <span className="mt-1 block text-xs text-muted-foreground">Sem quantidade livre na unidade. Quando chegar peça, faça a triagem de novo.</span> : null}</TableCell>
        </TableRow>)}</TableBody>
      </Table>

      {canOperate && steps.reconcile ? <section aria-label="Conciliação" className="rounded-lg border p-4">
        <h3 className="font-medium">Peças Entregues</h3>
        <p className="mb-3 text-sm text-muted-foreground">Selecione as peças devolvidas (Crédito). Peças sem devolução são consumidas (Débito).</p>
        <Table>
          <TableHeader><TableRow><TableHead>Peça</TableHead><TableHead>Entregue</TableHead><TableHead>Qtd. devolvida</TableHead></TableRow></TableHeader>
          <TableBody>{itemsWithStatus(request, "delivered").map((item) => <TableRow key={item.id}>
            <TableCell>{item.name}</TableCell>
            <TableCell className="font-mono tabular-nums">{item.qty_delivered} un.</TableCell>
            <TableCell><Input type="number" min={0} max={item.qty_delivered} className="w-24" aria-label={`Quantidade devolvida de ${item.name}`} value={returned[item.id] ?? 0} onChange={(e) => setReturned((cur) => ({ ...cur, [item.id]: clampQuantity(e.target.valueAsNumber, item.qty_delivered) }))} /></TableCell>
          </TableRow>)}</TableBody>
        </Table>
        <p className="mt-3 text-sm"><strong>Peças Utilizadas:</strong> {plural(summary.used, "peça", "peças")} (baixa definitiva) · <strong>Voltam ao saldo:</strong> {plural(summary.back, "peça", "peças")}</p>
      </section> : null}

      {canOperate && !closed ? <MovementFilesField id={`req-files-${request.id}`} queued={queuedFiles} onQueuedChange={setQueuedFiles} disabled={busy} /> : null}

      <section aria-label="Movimentações desta solicitação">
        <h3 className="mb-2 text-sm font-medium">O que já foi registrado</h3>
        {history.isPending ? <p className="text-sm text-muted-foreground">Carregando...</p> : history.error ? <ErrorState error={history.error} onRetry={() => void history.refetch()} /> : history.data.movements.length === 0
          ? <p className="text-sm text-muted-foreground">Nenhuma movimentação ainda. A triagem é a primeira.</p>
          : <ul className="space-y-2 text-sm">{history.data.movements.map((m) => <li key={m.id} className="rounded-md border p-2"><div><time dateTime={m.occurred_at} className="text-muted-foreground">{formatDateTime(m.occurred_at)}</time> · {movementLabel(m)} · {m.part_name} · <span className="font-mono">{formatDelta(m.delta)}</span> no saldo · {m.actor_name || "sistema"}</div><div className="mt-1"><MovementFilesCell movement={m} canOperate={canOperate} /></div></li>)}</ul>}
      </section>

      <DialogFooter className="gap-2 sm:justify-between">
        <div>{canOperate && steps.cancel ? <Button variant="outline" disabled={busy} onClick={() => setConfirm("cancel")}>Cancelar solicitação</Button> : null}</div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={onClose}>Fechar</Button>
          {canOperate && !closed ? <>
            {steps.triage ? <Button disabled={busy} onClick={() => triage.mutate()}>{triage.isPending ? "Fazendo triagem..." : "Fazer triagem"}</Button> : null}
            {stepButton("separate", "Marcar como separado", steps.separate)}
            {stepButton("deliver", "Confirmar Entrega", steps.deliver)}
            {stepButton("send", "Confirmar Envio", steps.send)}
            {stepButton("receive", "Confirmar Receb. Mov.", steps.receive)}
            {steps.reconcile ? <Button disabled={busy} onClick={() => setConfirm("reconcile")}>Confirmar Estorno</Button> : null}
          </> : null}
        </div>
      </DialogFooter>

      {confirm && confirm !== "reconcile" && confirm !== "cancel" ? <ConfirmDialog open onOpenChange={(o) => { if (!o) setConfirm(null); }} tone="default" pending={stepMutation.isPending}
        title={STEP_TITLE[confirm](idsFor(confirm).length)} description={STEP_TEXT[confirm]} confirmLabel={STEP_BUTTON[confirm]}
        onConfirm={() => stepMutation.mutate({ step: confirm, ids: idsFor(confirm) })} /> : null}
      {confirm === "reconcile" ? <ConfirmDialog open onOpenChange={(o) => { if (!o) setConfirm(null); }} tone="default" pending={reconcile.isPending}
        title="Confirmar o estorno?" description={`${plural(summary.back, "peça volta", "peças voltam")} ao saldo e ${plural(summary.used, "peça é baixada", "peças são baixadas")} de vez (consumo). Isso não pode ser desfeito aqui.`}
        confirmLabel="Confirmar Estorno" onConfirm={() => reconcile.mutate()} /> : null}
      {confirm === "cancel" ? <ConfirmDialog open onOpenChange={(o) => { if (!o) setConfirm(null); }} pending={cancel.isPending}
        title="Cancelar esta solicitação?" description="As peças reservadas voltam a ficar livres no estoque." confirmLabel="Cancelar solicitação" cancelLabel="Manter" onConfirm={() => cancel.mutate()} /> : null}
    </DialogContent>
  </Dialog>;
}

const STEP_DONE: Record<Step, string> = {
  separate: "Peças marcadas como separadas.",
  deliver: "Entrega confirmada: as peças saíram do saldo.",
  send: "Envio confirmado: as peças saíram do saldo da origem e estão em trânsito.",
  receive: "Recebimento confirmado: as peças entraram no saldo do destino.",
};
const STEP_TITLE: Record<Step, (n: number) => string> = {
  separate: (n) => `Marcar ${plural(n, "peça", "peças")} como separada?`,
  deliver: (n) => `Confirmar a entrega de ${plural(n, "peça", "peças")}?`,
  send: (n) => `Confirmar o envio de ${plural(n, "peça", "peças")}?`,
  receive: (n) => `Confirmar o recebimento de ${plural(n, "peça", "peças")}?`,
};
const STEP_TEXT: Record<Step, string> = {
  separate: "As peças ficam prontas para a entrega.",
  deliver: "As peças saem do saldo. Entrega parcial é permitida: as outras peças continuam esperando.",
  send: "As peças saem do saldo da unidade de origem e ficam em trânsito até o destino confirmar.",
  receive: "As peças entram no saldo da unidade de destino.",
};
const STEP_BUTTON: Record<Step, string> = { separate: "Marcar como separado", deliver: "Confirmar Entrega", send: "Confirmar Envio", receive: "Confirmar Receb. Mov." };
