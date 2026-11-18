import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, Send } from "lucide-react";
import {
  Badge, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, EmptyState,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { integrationsApi, type Delivery, type DeliveryStatus, type Integration, type IntegrationPolicy } from "../../../lib/ops/integrations-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { ErrorState, formatDateTime } from "../../shared/states";
import { reportSetupError } from "../manutencao/report-error";
import { deliveryStatusLabel, httpLabel, prettyBody } from "./integracoes-logic";

const STATUS_FILTER: ReadonlyArray<{ value: DeliveryStatus | "all"; label: string }> = [
  { value: "all", label: "Todas as situações" },
  { value: "sent", label: "Enviado" },
  { value: "pending", label: "Aguardando nova tentativa" },
  { value: "failed", label: "Falhou" },
];

const BADGE: Record<DeliveryStatus, "default" | "secondary" | "destructive"> = { sent: "default", pending: "secondary", failed: "destructive" };

interface Props {
  integration: Integration | null;
  policy: IntegrationPolicy | undefined;
  canOperate: boolean;
  onClose(): void;
}

export function HistoryDialog({ integration, policy, canOperate, onClose }: Props) {
  return (
    <Dialog open={integration !== null} onOpenChange={(next) => { if (!next) onClose(); }}>
      {integration ? <HistoryBody key={integration.id} integration={integration} policy={policy} canOperate={canOperate} /> : null}
    </Dialog>
  );
}

function HistoryBody({ integration, policy, canOperate }: { integration: Integration; policy: IntegrationPolicy | undefined; canOperate: boolean }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<DeliveryStatus | "all">("all");
  const [offset, setOffset] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [resending, setResending] = useState<Delivery | null>(null);
  const key = ["integration-deliveries", integration.id, status, offset] as const;
  const list = useQuery({
    queryKey: key,
    queryFn: () => integrationsApi.deliveries(integration.id, status === "all" ? "" : status, offset),
    refetchInterval: 10_000, // a fila anda sozinha: a situação se atualiza sem a pessoa recarregar
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["integration-deliveries", integration.id] });

  const test = useMutation({
    mutationFn: () => integrationsApi.sendTest(integration.id),
    onSuccess: () => { refresh(); setOffset(0); setStatus("all"); notify.success("Teste registrado. O resultado aparece na lista em instantes."); },
    onError: (error) => reportSetupError(error, "Não foi possível enviar o teste."),
  });
  const resend = useMutation({
    mutationFn: (d: Delivery) => integrationsApi.resend(integration.id, d.id),
    onSuccess: () => { refresh(); setResending(null); notify.success("Entrega recolocada na fila de envio."); },
    onError: (error) => { setResending(null); reportSetupError(error, "Não foi possível reenviar a entrega."); },
  });

  const total = list.data?.total ?? 0;
  const pageSize = 50;
  return (
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
      <DialogHeader>
        <DialogTitle>Histórico de entregas: {integration.name}</DialogTitle>
        <DialogDescription>
          Cada acontecimento avisado a esta integração. {policy ? `O histórico é apagado depois de ${policy.retention_days} dias.` : ""}
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Select value={status} onValueChange={(value) => { setStatus(value as DeliveryStatus | "all"); setOffset(0); }}>
          <SelectTrigger aria-label="Filtrar por situação" className="w-64"><SelectValue /></SelectTrigger>
          <SelectContent>
            {STATUS_FILTER.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={() => void list.refetch()}><RefreshCw className="size-4" aria-hidden="true" />Atualizar</Button>
          {canOperate ? (
            <Button type="button" disabled={test.isPending || !integration.enabled} title={integration.enabled ? undefined : "Ligue a integração para enviar um teste."} onClick={() => test.mutate()}>
              <Send className="size-4" aria-hidden="true" />{test.isPending ? "Enviando…" : "Enviar teste"}
            </Button>
          ) : null}
        </div>
      </div>

      {list.isPending ? (
        <p role="status" className="py-8 text-center text-sm text-muted-foreground">Carregando o histórico…</p>
      ) : list.error || !list.data ? (
        <ErrorState error={list.error ?? new Error("histórico")} onRetry={() => void list.refetch()} />
      ) : list.data.items.length === 0 ? (
        <EmptyState
          title={status === "all" ? "Nenhuma entrega registrada" : "Nenhuma entrega com esta situação"}
          description={status === "all" ? "Quando um dos eventos escolhidos acontecer, ou quando você enviar um teste, a entrega aparece aqui." : "Troque o filtro para ver as outras entregas."}
        />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Data</TableHead>
                <TableHead>Evento</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead>Código de resposta</TableHead>
                <TableHead className="text-right">Tentativas</TableHead>
                <TableHead><span className="sr-only">Ações</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data.items.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="whitespace-nowrap">{formatDateTime(d.created_at)}</TableCell>
                  <TableCell>{d.event_label}{d.test ? <Badge variant="outline" className="ml-2">Teste</Badge> : null}</TableCell>
                  <TableCell><Badge variant={BADGE[d.status]}>{deliveryStatusLabel(d)}</Badge></TableCell>
                  <TableCell>{httpLabel(d.status_code)}</TableCell>
                  <TableCell className="text-right">{d.attempts} de {d.max_attempts}</TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    <Button type="button" variant="ghost" size="sm" onClick={() => setOpenId(d.id)}>Ver detalhes</Button>
                    {canOperate && d.status !== "pending" ? <Button type="button" variant="ghost" size="sm" onClick={() => setResending(d)}>Reenviar</Button> : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="flex items-center justify-between text-sm text-muted-foreground">
            <span>{offset + 1} a {Math.min(offset + pageSize, total)} de {total}</span>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - pageSize))}>Mais recentes</Button>
              <Button type="button" variant="outline" size="sm" disabled={offset + pageSize >= total} onClick={() => setOffset(offset + pageSize)}>Mais antigas</Button>
            </div>
          </div>
        </>
      )}

      <DeliveryDetail integrationId={integration.id} deliveryId={openId} onClose={() => setOpenId(null)} />
      <ConfirmDialog
        open={resending !== null}
        onOpenChange={(open) => { if (!open) setResending(null); }}
        title="Reenviar esta entrega?"
        description="Vai o mesmo conteúdo e o mesmo identificador da entrega original, para o mesmo endereço. O seu sistema pode descartar se já tiver processado."
        confirmLabel="Reenviar"
        tone="default"
        pending={resend.isPending}
        onConfirm={() => { if (resending) resend.mutate(resending); }}
      />
    </DialogContent>
  );
}

function DeliveryDetail({ integrationId, deliveryId, onClose }: { integrationId: string; deliveryId: string | null; onClose(): void }) {
  const detail = useQuery({
    queryKey: ["integration-delivery", integrationId, deliveryId],
    queryFn: () => integrationsApi.delivery(integrationId, deliveryId ?? ""),
    enabled: deliveryId !== null,
  });
  const d = detail.data?.delivery;
  return (
    <Dialog open={deliveryId !== null} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Detalhes da entrega</DialogTitle>
          <DialogDescription>O conteúdo enviado e o resultado de cada tentativa.</DialogDescription>
        </DialogHeader>
        {detail.isPending ? (
          <p role="status" className="py-6 text-center text-sm text-muted-foreground">Carregando…</p>
        ) : detail.error || !d ? (
          <ErrorState error={detail.error ?? new Error("entrega")} onRetry={() => void detail.refetch()} />
        ) : (
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
              <dt className="text-muted-foreground">Evento</dt><dd>{d.event_label}{d.test ? " (teste)" : ""}</dd>
              <dt className="text-muted-foreground">Situação</dt><dd>{deliveryStatusLabel(d)}</dd>
              <dt className="text-muted-foreground">Registrada em</dt><dd>{formatDateTime(d.created_at)}</dd>
              {d.delivered_at ? <><dt className="text-muted-foreground">Enviada em</dt><dd>{formatDateTime(d.delivered_at)}</dd></> : null}
              {d.next_attempt_at ? <><dt className="text-muted-foreground">Próxima tentativa</dt><dd>{formatDateTime(d.next_attempt_at)}</dd></> : null}
              <dt className="text-muted-foreground">Identificador da entrega</dt><dd className="font-mono text-xs break-all">{d.id}</dd>
              {d.resend_count > 0 ? <><dt className="text-muted-foreground">Reenvios à mão</dt><dd>{d.resend_count}</dd></> : null}
            </dl>
            {d.error ? <p role="status" className="rounded-md border border-destructive/40 p-2 text-destructive">{d.error}</p> : null}
            {d.response ? (
              <div>
                <h3 className="mb-1 font-medium">Resposta do seu sistema (só um trecho)</h3>
                <pre className="max-h-32 overflow-auto rounded-md border bg-muted p-2 text-xs whitespace-pre-wrap">{d.response}</pre>
              </div>
            ) : null}
            <div>
              <h3 className="mb-1 font-medium">Conteúdo enviado</h3>
              <pre className="max-h-64 overflow-auto rounded-md border bg-muted p-2 text-xs">{prettyBody(d.body)}</pre>
            </div>
            <div>
              <h3 className="mb-1 font-medium">Tentativas</h3>
              {(d.attempt_list ?? []).length === 0 ? (
                <p className="text-muted-foreground">Nenhuma tentativa feita ainda.</p>
              ) : (
                <ol className="space-y-1">
                  {(d.attempt_list ?? []).map((a, index) => (
                    <li key={index} className="flex flex-wrap gap-x-3">
                      <span>{index + 1}ª</span><span>{formatDateTime(a.at)}</span><span>{httpLabel(a.status_code)}</span><span>{a.duration_ms} ms</span>
                      {a.error ? <span className="text-destructive">{a.error}</span> : null}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
