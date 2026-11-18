import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "ui";
import { acquisitionApi, type AcqDetail } from "../../../lib/ops/acquisition-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { formatDateTime } from "../../shared/states";
import { formatCurrency } from "../module-utils";
import { approvalLine, approverText, phaseLabel } from "./acquisition-logic";
import { useAcqAction } from "./use-acquisition";

/** Bloco de aprovação das fases 3 e 4: quem aprova, Confirmar e Recusar cotação. */
export function ApprovalBlock({ detail, canDecide }: { detail: AcqDetail; canDecide: boolean }) {
  const [dialog, setDialog] = useState<"approve" | "refuse" | null>(null);
  const { approval } = detail;
  const approve = useAcqAction(detail.id, () => acquisitionApi.approve(detail.id), { success: "Aprovação registrada.", error: "Não foi possível aprovar." }, () => setDialog(null));
  const refuse = useAcqAction(detail.id, (reason: string) => acquisitionApi.refuse(detail.id, reason), { success: "Cotação recusada. Ela voltou para a fase anterior.", error: "Não foi possível recusar." }, () => setDialog(null));
  const stage = phaseLabel(detail.phase);
  return <Card>
    <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="size-5" aria-hidden="true" />{stage}</CardTitle>
      <CardDescription>Quem pode aprovar: {approverText(approval)}{approval.amount > 0 ? ` · Valor em análise: ${formatCurrency(approval.amount)}` : ""}</CardDescription></CardHeader>
    <CardContent>
      {canDecide ? <div className="flex flex-wrap items-center gap-2">
        <Button disabled={!approval.can_approve || approve.isPending} onClick={() => setDialog("approve")}>Confirmar</Button>
        <Button variant="outline" disabled={refuse.isPending} onClick={() => setDialog("refuse")}>Recusar cotação</Button>
        {!approval.can_approve && approval.reason ? <p role="status" className="text-sm text-muted-foreground">{approval.reason}</p> : null}
      </div> : null}
      {dialog === "approve" ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setDialog(null); }} title={`Aprovar a etapa ${stage}?`} description="A aprovação fica registrada com o seu nome e a cotação segue para a próxima etapa." confirmLabel="Confirmar" tone="default" pending={approve.isPending} onConfirm={() => approve.mutate(undefined)} /> : null}
      {dialog === "refuse" ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setDialog(null); }} variant="reason" reasonLabel="Motivo da recusa" title="Recusar esta cotação?" description="A cotação volta para a fase anterior." confirmLabel="Recusar cotação" pending={refuse.isPending} onConfirm={(reason) => refuse.mutate(reason)} /> : null}
    </CardContent>
  </Card>;
}

/** Histórico de aprovações e recusas; as anuladas aparecem riscadas. */
export function ApprovalHistory({ detail }: { detail: AcqDetail }) {
  if (detail.approvals.length === 0) return null;
  return <Card>
    <CardHeader><CardTitle>Histórico de aprovações</CardTitle></CardHeader>
    <CardContent><ul className="space-y-2 text-sm">{detail.approvals.map((record) => <li key={record.id} className="flex flex-wrap items-center gap-2">
      <span className={record.voided ? "text-muted-foreground line-through" : ""}>{approvalLine(record, formatDateTime(record.created_at))}</span>
      {record.voided ? <Badge variant="outline">anulada</Badge> : null}
    </li>)}</ul></CardContent>
  </Card>;
}
