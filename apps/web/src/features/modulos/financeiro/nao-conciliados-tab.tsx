import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Handshake, Search } from "lucide-react";
import {
  Badge, Button, Card, CardContent, CardHeader, CardTitle, Checkbox, EmptyState, Input, KpiTile, Label,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { financeApi, type PendingWorkshop } from "../../../lib/ops/finance-api";
import { useBusinessContext } from "../../shared/api";
import { ErrorState, formatDateTime, PageSkeleton } from "../../shared/states";
import { formatCurrency } from "../module-utils";
import { ConciliarDialog } from "./conciliar-dialog";
import { conciliarButtonBlock } from "./finance-logic";

/** Aba «Não conciliados»: O.S. finalizadas pela oficina e ainda sem fatura, por oficina. */
export function NaoConciliadosTab({ canOperate }: { canOperate: boolean }) {
  const { tenantId } = useBusinessContext();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [dialog, setDialog] = useState<{ workshopId: string; ids: string[] } | undefined>();
  const query = useQuery({ queryKey: ["financeiro-pending", tenantId, search.trim()], queryFn: () => financeApi.pending(undefined, search), placeholderData: (previous) => previous });
  const dialogWorkshop = useMemo<PendingWorkshop | undefined>(() => query.data?.workshops.find((w) => w.workshop_id === dialog?.workshopId), [query.data, dialog]);

  if (query.isPending) return <PageSkeleton cards={3} />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const { workshops } = query.data;

  const toggle = (workshopId: string, orderId: string, checked: boolean) =>
    setSelected((prev) => {
      const current = prev[workshopId] ?? [];
      return { ...prev, [workshopId]: checked ? [...current, orderId] : current.filter((id) => id !== orderId) };
    });

  return <div className="space-y-6">
    <div className="max-w-sm"><Label htmlFor="pending-search">Buscar por O.S. ou placa</Label><div className="relative mt-2"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input id="pending-search" className="pl-9" maxLength={60} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Ex.: OS-2026-0004 ou ABC1D23" /></div></div>
    {workshops.length === 0 ? <EmptyState icon={Handshake} title={search.trim() ? "Nenhuma O.S. encontrada" : "Nada para conciliar"} description={search.trim() ? "Tente outro número de O.S. ou outra placa." : "Quando uma oficina finalizar os serviços de uma O.S., ela aparece aqui para conciliar."} /> : workshops.map((workshop) => {
      const checked = selected[workshop.workshop_id] ?? [];
      const blockReason = conciliarButtonBlock(checked.length);
      return <Card key={workshop.workshop_id}>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3"><CardTitle>{workshop.workshop_name}</CardTitle>
          {canOperate ? <div className="flex flex-wrap items-center gap-2">
            {blockReason ? <span className="text-xs text-muted-foreground">{blockReason}</span> : null}
            <Button size="sm" disabled={Boolean(blockReason)} title={blockReason ?? undefined} onClick={() => setDialog({ workshopId: workshop.workshop_id, ids: checked })}>Conciliar{checked.length > 0 ? ` (${checked.length})` : ""}</Button>
          </div> : null}
        </CardHeader>
        <CardContent>
          <section aria-label={`Totais de ${workshop.workshop_name}`} className="mb-4 grid gap-3 sm:grid-cols-3">
            <KpiTile label="Serviços" value={formatCurrency(workshop.totals.services)} intent="neutral" />
            <KpiTile label="Peças" value={formatCurrency(workshop.totals.parts)} intent="neutral" />
            <KpiTile label="Total" value={formatCurrency(workshop.totals.total)} intent="neutral" />
          </section>
          <Table><TableHeader><TableRow>
            {canOperate ? <TableHead className="w-10"><span className="sr-only">Selecionar</span></TableHead> : null}
            <TableHead>O.S.</TableHead><TableHead>ID/Placa</TableHead><TableHead>Datas da O.S.</TableHead><TableHead className="text-right">Valor</TableHead><TableHead>Finalizada em</TableHead><TableHead>Status NF</TableHead><TableHead className="text-right">Valor oficina</TableHead>
          </TableRow></TableHeader><TableBody>{workshop.items.map((item) => <TableRow key={item.service_order_id}>
            {canOperate ? <TableCell><Checkbox aria-label={`Selecionar ${item.code}`} checked={checked.includes(item.service_order_id)} onCheckedChange={(value) => toggle(workshop.workshop_id, item.service_order_id, value === true)} /></TableCell> : null}
            <TableCell className="font-mono text-xs">{item.code}<span className="block max-w-48 truncate font-sans text-muted-foreground">{item.title}</span></TableCell>
            <TableCell>{item.plate || "--"}<span className="block text-xs text-muted-foreground">{item.model}</span></TableCell>
            <TableCell className="text-xs">Aberta em {formatDateTime(item.opened_at)}</TableCell>
            <TableCell className="text-right font-mono tabular-nums">{formatCurrency(item.approved_total)}</TableCell>
            <TableCell className="text-xs">{item.finalized_at ? formatDateTime(item.finalized_at) : "--"}{item.conciliate_later ? <span className="block text-muted-foreground">Conciliar depois</span> : null}</TableCell>
            <TableCell><Badge variant={item.nf_status === "pending" ? "destructive" : item.nf_status === "attached" ? "secondary" : "outline"}>{item.nf_status_label}</Badge></TableCell>
            <TableCell className="text-right font-mono font-semibold tabular-nums">{formatCurrency(item.workshop_total)}</TableCell>
          </TableRow>)}</TableBody></Table>
        </CardContent>
      </Card>;
    })}
    {dialog && dialogWorkshop ? <ConciliarDialog key={dialog.workshopId} workshop={dialogWorkshop} initialIds={dialog.ids.filter((id) => dialogWorkshop.items.some((item) => item.service_order_id === id))} onClose={() => { setDialog(undefined); setSelected((prev) => ({ ...prev, [dialog.workshopId]: [] })); }} /> : null}
  </div>;
}
