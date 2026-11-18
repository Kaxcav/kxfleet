import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Package, Plus } from "lucide-react";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "ui";
import { partsApi, type PartRequestRow } from "../../../lib/ops/parts-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { FilterSelect } from "../../shared/filters";
import { notify } from "../../shared/notify";
import { ErrorState, formatDateTime, PageSkeleton } from "../../shared/states";
import { formatCurrency } from "../module-utils";
import { partsKey } from "./pecas-data";
import { allowedRequestActions, buildRejectBody, filterRequests, REQUEST_STATUSES, requestHistory, requestStatusLabel, type RequestStatus } from "./pecas-logic";

export const requestsKey = (tenantId: string) => [...partsKey(tenantId), "pedidos"] as const;

const badgeVariant = (status: RequestStatus) => (status === "received" ? "secondary" : status === "approved" ? "outline" : status === "rejected" ? "destructive" : "default");

export function RequestsTab({ canOperate, tenantId, onNew }: { canOperate: boolean; tenantId: string; onNew(): void }) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: requestsKey(tenantId), queryFn: () => partsApi.listRequests() });
  const [status, setStatus] = useState<RequestStatus | undefined>();
  const [rejecting, setRejecting] = useState<PartRequestRow | undefined>();
  const done = (message: string) => { void queryClient.invalidateQueries({ queryKey: partsKey(tenantId) }); notify.success(message); };
  const approve = useMutation({
    mutationFn: (id: string) => partsApi.approveRequest(id),
    onSuccess: (row) => done(`Pedido ${row.code} aprovado.`),
    onError: (err) => notify.error(err, "Não foi possível aprovar o pedido."),
  });
  const receive = useMutation({
    mutationFn: (id: string) => partsApi.receiveRequest(id),
    onSuccess: (row) => done(`Pedido ${row.code} marcado como recebido.`),
    onError: (err) => notify.error(err, "Não foi possível marcar o pedido como recebido."),
  });
  const reject = useMutation({
    mutationFn: (input: { id: string; reason: string }) => partsApi.rejectRequest(input.id, buildRejectBody(input.reason).reason),
    onSuccess: (row) => { done(`Pedido ${row.code} rejeitado.`); setRejecting(undefined); },
    onError: (err) => notify.error(err, "Não foi possível rejeitar o pedido."),
  });
  const busy = approve.isPending || receive.isPending || reject.isPending;
  const rows = query.data?.items ?? [];
  const visible = filterRequests(rows, status);

  return <Card>
    <CardHeader><CardTitle>Pedidos de peça</CardTitle><CardDescription>Pedidos com peça, ativo, O.S., custo e situação.</CardDescription></CardHeader>
    <CardContent>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <FilterSelect id="part-request-status" label="Filtrar pedidos por situação" value={status} allLabel="Todas as situações" options={[...REQUEST_STATUSES]} onChange={(value) => setStatus(value as RequestStatus | undefined)} />
      </div>
      {query.isPending ? <PageSkeleton cards={1} /> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        : visible.length === 0 ? <EmptyState icon={Package} title={rows.length === 0 ? "Nenhum pedido de peça" : "Nenhum pedido nesta situação"} description={rows.length === 0 ? "Quando alguém pedir uma peça para um ativo, o pedido aparece aqui." : "Mude o filtro para ver os outros pedidos."} action={canOperate && rows.length === 0 ? <Button onClick={onNew}><Plus aria-hidden="true" />Pedir peça</Button> : undefined} />
        : <Table>
          <TableHeader><TableRow><TableHead>Pedido</TableHead><TableHead>Peça</TableHead><TableHead>Ativo</TableHead><TableHead>Quantidade</TableHead><TableHead>Total</TableHead><TableHead>O.S.</TableHead><TableHead>Situação</TableHead><TableHead>Solicitada em</TableHead>{canOperate ? <TableHead><span className="sr-only">Ações</span></TableHead> : null}</TableRow></TableHeader>
          <TableBody>{visible.map((request) => {
            const history = requestHistory(request);
            const actions = allowedRequestActions(request.status);
            return <TableRow key={request.id}>
              <TableCell className="font-mono text-xs">{request.code}</TableCell>
              <TableCell><strong>{request.part_name}</strong><span className="block font-mono text-xs text-muted-foreground">{request.part_sku}</span></TableCell>
              <TableCell><Link to="/veiculos/$id" params={{ id: request.vehicle_id }} className="font-mono font-medium hover:underline">{request.vehicle_plate}</Link><span className="block text-xs text-muted-foreground">{request.unit_name}</span></TableCell>
              <TableCell className="font-mono tabular-nums">{request.quantity}</TableCell>
              <TableCell className="font-mono tabular-nums">{formatCurrency(request.total_cost)}</TableCell>
              <TableCell className="font-mono text-xs">{request.work_order_code || "--"}</TableCell>
              <TableCell>
                <Badge variant={badgeVariant(request.status)}>{requestStatusLabel(request.status)}</Badge>
                {history.map((row) => <span key={row.verb} className="mt-1 block text-xs text-muted-foreground">{row.verb} por {row.by || "--"} em <time dateTime={row.at}>{formatDateTime(row.at)}</time></span>)}
                {request.status === "rejected" && request.rejection_reason ? <span className="mt-1 block text-xs">Motivo: {request.rejection_reason}</span> : null}
              </TableCell>
              <TableCell><time dateTime={request.created_at}>{formatDateTime(request.created_at)}</time></TableCell>
              {canOperate ? <TableCell className="whitespace-nowrap text-right">
                {actions.includes("approve") ? <Button variant="outline" size="sm" disabled={busy} aria-label={`Aprovar pedido ${request.code}`} onClick={() => approve.mutate(request.id)}>Aprovar</Button> : null}
                {actions.includes("reject") ? <Button variant="ghost" size="sm" disabled={busy} aria-label={`Rejeitar pedido ${request.code}`} onClick={() => setRejecting(request)}>Rejeitar</Button> : null}
                {actions.includes("receive") ? <Button variant="outline" size="sm" disabled={busy} aria-label={`Marcar pedido ${request.code} como recebida`} onClick={() => receive.mutate(request.id)}>Marcar como recebida</Button> : null}
              </TableCell> : null}
            </TableRow>;
          })}</TableBody>
        </Table>}
    </CardContent>
    <ConfirmDialog key={rejecting?.id ?? "none"} open={rejecting !== undefined} onOpenChange={(open) => { if (!open) setRejecting(undefined); }}
      variant="reason" minReasonLength={1} reasonLabel="Motivo da rejeição" title="Rejeitar pedido"
      description={<>O pedido <strong>{rejecting?.code}</strong> será rejeitado e não poderá mais ser aprovado. Conte o motivo para quem pediu.</>}
      confirmLabel="Rejeitar" pending={reject.isPending} onConfirm={(reason) => rejecting && reject.mutate({ id: rejecting.id, reason })} />
  </Card>;
}
