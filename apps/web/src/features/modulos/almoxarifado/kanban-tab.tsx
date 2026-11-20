import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, ClipboardList, History, Plus, RefreshCw, ShoppingBasket, Wrench } from "lucide-react";
import { Badge, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, EmptyState } from "ui";
import { stockApi, type StockRequest } from "../../../lib/ops/stock-api";
import { ErrorState, formatDateTime, PageSkeleton } from "../../shared/states";
import { plural } from "../../shared/labels";
import { OpenRequestDialog, type OpenKind } from "./open-request-dialog";
import { ReplenishmentDialog } from "./replenishment-dialog";
import { RequestDialog } from "./request-dialog";
import { assetInfoText, badgeTone, groupKanban, itemStatusTone, KANBAN_COLUMNS, REQUEST_KIND_LABELS } from "./stock-logic";
import { useStockKeys, useStockLookups } from "./stock-queries";

export function KanbanTab({ canOperate, onOpenHistory }: { canOperate: boolean; onOpenHistory(): void }) {
  const keys = useStockKeys();
  const query = useQuery({ queryKey: keys.kanban, queryFn: () => stockApi.kanban() });
  const lookups = useStockLookups();
  const [chooser, setChooser] = useState(false);
  const [opening, setOpening] = useState<OpenKind | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const requests = query.data?.requests ?? [];
  const groups = groupKanban(requests);
  const current: StockRequest | undefined = requests.find((r) => r.id === openId);

  const choose = (kind: OpenKind) => { setChooser(false); setOpening(kind); };

  return <div>
    <div className="mb-4 flex flex-wrap items-center gap-2">
      {canOperate ? <Button onClick={() => setChooser(true)} disabled={lookups.isPending || Boolean(lookups.error)}><Plus aria-hidden="true" />Abrir Solicitação</Button> : null}
      <Button variant="outline" onClick={onOpenHistory}><History aria-hidden="true" />Histórico de movimentações</Button>
      <Button variant="outline" onClick={() => void query.refetch()} disabled={query.isFetching}><RefreshCw aria-hidden="true" className={query.isFetching ? "animate-spin" : undefined} />Recarregar kanban</Button>
    </div>

    {query.isPending ? <PageSkeleton cards={3} /> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : <div className="grid items-start gap-4 lg:grid-cols-3">
      {KANBAN_COLUMNS.map((column) => {
        const cards = groups[column.stage];
        return <section key={column.stage} aria-label={column.title} className="rounded-lg border bg-muted/30 p-3">
          <header className="mb-3 flex items-center justify-between gap-2"><h2 className="text-sm font-semibold tracking-wide">{column.title}</h2><Badge variant="secondary">{cards.length}</Badge></header>
          <p className="mb-3 text-xs text-muted-foreground">{column.hint}</p>
          {cards.length === 0 ? <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">Nenhuma solicitação aqui.</p> : <ul className="space-y-3">{cards.map((request) => <li key={request.id}>
            <button type="button" onClick={() => setOpenId(request.id)} className="w-full rounded-md border bg-card p-3 text-left shadow-sm transition hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              <span className="flex items-center justify-between gap-2"><strong className="font-mono text-sm">{request.code}</strong><span className="text-xs text-muted-foreground">{REQUEST_KIND_LABELS[request.kind]}</span></span>
              <span className="mt-1 block text-sm">{request.kind === "service_order" ? <>O.S. {request.service_order_code}{request.vehicle_plate ? ` · ${request.vehicle_plate}` : ""}</> : <>{request.unit_name} → {request.dest_unit_name}</>}</span>
              {request.kind === "service_order" && assetInfoText(request) ? <span className="mt-1 block text-xs text-muted-foreground">{assetInfoText(request)}</span> : null}
              <span className="mt-1 block text-xs text-muted-foreground">{plural(request.items.length, "peça", "peças")} · {formatDateTime(request.created_at)}</span>
              <span className="mt-2 flex flex-wrap gap-1">
                {request.badges.map((b) => <Badge key={b.label} variant={badgeTone(b.severity)}>{b.label}</Badge>)}
                {request.items.slice(0, 3).map((item) => <Badge key={item.id} variant={itemStatusTone(item.status)} className="max-w-full truncate">{item.name}: {item.status_label}</Badge>)}
              </span>
            </button>
          </li>)}</ul>}
        </section>;
      })}
    </div>}
    {!query.isPending && !query.error && requests.length === 0 ? <div className="mt-4"><EmptyState icon={ClipboardList} title="Nenhuma solicitação aberta" description="Quando alguém pedir peças para uma O.S. ou uma transferência entre unidades, o pedido aparece em SOLICITAÇÕES." /></div> : null}

    <Dialog open={chooser} onOpenChange={setChooser}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Abrir Solicitação</DialogTitle><DialogDescription>O que você precisa pedir?</DialogDescription></DialogHeader>
        <div className="grid gap-3">
          <button type="button" onClick={() => choose("replenishment")} className="rounded-lg border bg-card p-4 text-left transition hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"><span className="flex items-center gap-2 font-semibold"><ShoppingBasket className="size-5" aria-hidden="true" />Reposição</span><span className="mt-1 block text-sm text-muted-foreground">Repor estoque da unidade: revisa a lista e abre uma compra para cotação.</span></button>
          <button type="button" onClick={() => choose("transfer")} className="rounded-lg border bg-card p-4 text-left transition hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"><span className="flex items-center gap-2 font-semibold"><ArrowLeftRight className="size-5" aria-hidden="true" />Movimentação</span><span className="mt-1 block text-sm text-muted-foreground">Transferir entre unidades.</span></button>
          <button type="button" onClick={() => choose("service_order")} className="rounded-lg border bg-card p-4 text-left transition hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"><span className="flex items-center gap-2 font-semibold"><Wrench className="size-5" aria-hidden="true" />Peças para uma O.S.</span><span className="mt-1 block text-sm text-muted-foreground">Escolha a O.S. e as peças que a oficina precisa.</span></button>
        </div>
      </DialogContent>
    </Dialog>

    {opening === "replenishment" && lookups.data ? <ReplenishmentDialog lookups={lookups.data} onClose={() => setOpening(null)} /> : null}
    {(opening === "transfer" || opening === "service_order") && lookups.data ? <OpenRequestDialog kind={opening} lookups={lookups.data} onClose={() => setOpening(null)} onCreated={(r) => { setOpening(null); setOpenId(r.id); }} /> : null}
    {current ? <RequestDialog request={current} canOperate={canOperate} onClose={() => setOpenId(null)} /> : null}
  </div>;
}
