import { useQuery } from "@tanstack/react-query";
import { CheckCheck } from "lucide-react";
import { Badge, EmptyState, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "ui";
import { financeApi } from "../../../lib/ops/finance-api";
import { useBusinessContext } from "../../shared/api";
import { ErrorState, formatDateTime, PageSkeleton } from "../../shared/states";
import { formatCurrency } from "../module-utils";
import { statusTone } from "./finance-logic";

/** Aba «Conciliados»: O.S. que já estão numa fatura (aguardando pagamento ou paga). */
export function ConciliadosTab() {
  const { tenantId } = useBusinessContext();
  const query = useQuery({ queryKey: ["financeiro-conciliated", tenantId], queryFn: () => financeApi.conciliated() });
  if (query.isPending) return <PageSkeleton cards={2} />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const items = query.data.items;
  if (items.length === 0) return <EmptyState icon={CheckCheck} title="Nenhuma O.S. conciliada" description="As O.S. aparecem aqui depois de entrarem em uma fatura." />;
  return <Table><TableHeader><TableRow><TableHead>O.S.</TableHead><TableHead>ID/Placa</TableHead><TableHead>Oficina</TableHead><TableHead>Fatura</TableHead><TableHead>Situação</TableHead><TableHead className="text-right">Valor oficina</TableHead><TableHead>Conciliada em</TableHead></TableRow></TableHeader>
    <TableBody>{items.map((item) => <TableRow key={`${item.bill_id}-${item.service_order_id}`}>
      <TableCell className="font-mono text-xs">{item.code}</TableCell><TableCell>{item.plate || "--"}</TableCell><TableCell>{item.workshop_name}</TableCell>
      <TableCell>Nº {item.bill_number}</TableCell><TableCell><Badge variant={statusTone(item.bill_status)}>{item.bill_status_label}</Badge></TableCell>
      <TableCell className="text-right font-mono tabular-nums">{formatCurrency(item.workshop_total)}</TableCell><TableCell className="text-xs">{formatDateTime(item.conciliated_at)}</TableCell>
    </TableRow>)}</TableBody></Table>;
}
