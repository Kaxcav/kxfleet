import { useQuery } from "@tanstack/react-query";
import { Badge, EmptyState, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "ui";
import { stockApi } from "../../../lib/ops/stock-api";
import { ErrorState, formatDateTime, PageSkeleton } from "../../shared/states";
import { useOsAccess } from "../os/os-data";
import { MovementFilesCell } from "./movement-files-field";
import { formatDelta, movementLabel } from "./stock-logic";
import { useStockKeys } from "./stock-queries";

/** Histórico de movimentações: o razão do estoque, da mais nova para a mais antiga (últimas 300). */
export function HistoryTab() {
  const { canOperate } = useOsAccess();
  const keys = useStockKeys();
  const query = useQuery({ queryKey: [...keys.history, "all"], queryFn: () => stockApi.movements({ limit: 300 }) });
  if (query.isPending) return <PageSkeleton cards={2} />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const { movements } = query.data;
  if (movements.length === 0) return <EmptyState title="Nenhuma movimentação registrada" description="Entradas, reservas, entregas, devoluções e transferências aparecem aqui assim que acontecerem." />;
  return <Table>
    <TableHeader><TableRow><TableHead>Quando</TableHead><TableHead>Movimentação</TableHead><TableHead>Peça</TableHead><TableHead>Unidade</TableHead><TableHead>No saldo</TableHead><TableHead>Saldo depois</TableHead><TableHead>Solicitação / O.S.</TableHead><TableHead>Quem fez</TableHead><TableHead>Anexos</TableHead></TableRow></TableHeader>
    <TableBody>{movements.map((m) => <TableRow key={m.id}>
      <TableCell><time dateTime={m.occurred_at}>{formatDateTime(m.occurred_at)}</time></TableCell>
      <TableCell><Badge variant="outline">{movementLabel(m)}</Badge>{m.reason ? <span className="mt-1 block text-xs text-muted-foreground">{m.reason}</span> : m.origin ? <span className="mt-1 block text-xs text-muted-foreground">{m.origin}</span> : null}</TableCell>
      <TableCell><strong>{m.part_name}</strong><span className="block font-mono text-xs text-muted-foreground">{m.sku}</span></TableCell>
      <TableCell>{m.unit_name || "--"}</TableCell>
      <TableCell className="font-mono tabular-nums">{m.delta === 0 ? (m.reserved_delta !== 0 ? `reservado ${formatDelta(m.reserved_delta)}` : "--") : formatDelta(m.delta)}</TableCell>
      <TableCell className="font-mono tabular-nums">{m.balance_after ?? "--"}</TableCell>
      <TableCell className="font-mono text-xs">{m.request_code || "--"}{m.work_order_code ? ` · ${m.work_order_code}` : ""}{m.vehicle_plate ? ` · ${m.vehicle_plate}` : ""}</TableCell>
      <TableCell>{m.actor_name || "--"}</TableCell>
      <TableCell><MovementFilesCell movement={m} canOperate={canOperate} /></TableCell>
    </TableRow>)}</TableBody>
  </Table>;
}
