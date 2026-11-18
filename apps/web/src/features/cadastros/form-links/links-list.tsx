import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2 } from "lucide-react";
import { Badge, Button, EmptyState, Skeleton, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "ui";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { MISSING_VALUE } from "../../shared/labels";
import { notify } from "../../shared/notify";
import { ErrorState, formatDateTime } from "../../shared/states";
import { formLinksApi } from "./form-link-api";
import { canCancel, endLabel, statusLabel, type FormLink } from "./form-link-logic";

const STATUS_VARIANT: Record<string, "secondary" | "outline" | "destructive"> = { active: "secondary", answered: "outline", expired: "outline", cancelled: "destructive" };

/** Lista dos links do formulário: situação, quem criou, quando, final do link e "Cancelar link" com confirmação. */
export function LinksList({ templateId, onGenerate }: { templateId: string; onGenerate?: () => void }) {
  const queryClient = useQueryClient();
  const [cancelling, setCancelling] = useState<FormLink>();
  const query = useQuery({ queryKey: ["form-links", templateId], queryFn: () => formLinksApi.list(templateId) });
  const cancel = useMutation({
    mutationFn: (link: FormLink) => formLinksApi.cancel(link.id),
    onSuccess: (_result, link) => {
      notify.success(`Link ${endLabel(link.token_last4)} cancelado. Quem tiver o endereço não consegue mais responder.`);
      setCancelling(undefined);
      void queryClient.invalidateQueries({ queryKey: ["form-links", templateId] });
    },
    onError: (error) => { notify.error(error, "Não foi possível cancelar o link."); setCancelling(undefined); },
  });

  if (query.isPending) return <div className="space-y-2" aria-label="Carregando links">{[0, 1, 2].map((index) => <Skeleton key={index} className="h-10 w-full" />)}</div>;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} title="Não foi possível carregar os links" />;
  const links = query.data.items;
  if (links.length === 0) {
    return <EmptyState icon={Link2} title="Nenhum link gerado ainda" description="Gere um link para uma oficina, fornecedor ou motorista responder este formulário sem precisar de usuário." action={onGenerate ? <Button onClick={onGenerate}>Gerar link de preenchimento</Button> : undefined} />;
  }
  return <>
    <div className="max-h-[50vh] overflow-auto rounded-md border">
      <Table>
        <TableHeader><TableRow>
          <TableHead>Situação</TableHead><TableHead>Ativo</TableHead><TableHead>Link</TableHead><TableHead>Criado por</TableHead><TableHead>Criado em</TableHead><TableHead>Respondido por</TableHead><TableHead><span className="sr-only">Ações</span></TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {links.map((link) => <TableRow key={link.id}>
            <TableCell><Badge variant={STATUS_VARIANT[link.status] ?? "outline"}>{statusLabel(link.status)}</Badge></TableCell>
            <TableCell className="font-mono">{link.vehicle_plate ?? MISSING_VALUE}</TableCell>
            <TableCell className="font-mono" title="Final do link">{endLabel(link.token_last4)}</TableCell>
            <TableCell>{link.created_by_name ?? MISSING_VALUE}</TableCell>
            <TableCell className="whitespace-nowrap">{formatDateTime(link.created_at)}{link.note ? <span className="block text-xs text-muted-foreground">{link.note}</span> : null}</TableCell>
            <TableCell>{link.responder_name ?? MISSING_VALUE}{link.answered_at ? <span className="block text-xs text-muted-foreground">{formatDateTime(link.answered_at)}</span> : null}</TableCell>
            <TableCell>{canCancel(link) ? <Button type="button" variant="ghost" size="sm" onClick={() => setCancelling(link)} aria-label={`Cancelar o link ${endLabel(link.token_last4)}`}>Cancelar link</Button> : null}</TableCell>
          </TableRow>)}
        </TableBody>
      </Table>
    </div>
    <ConfirmDialog
      open={Boolean(cancelling)}
      onOpenChange={(open) => { if (!open && !cancel.isPending) setCancelling(undefined); }}
      title={`Cancelar o link ${endLabel(cancelling?.token_last4)}?`}
      description="Quem tiver este endereço não vai mais conseguir abrir nem responder o formulário. Isso não pode ser desfeito: para liberar de novo, gere outro link."
      confirmLabel="Cancelar link"
      cancelLabel="Voltar"
      pending={cancel.isPending}
      onConfirm={() => { if (cancelling) cancel.mutate(cancelling); }}
    />
  </>;
}
