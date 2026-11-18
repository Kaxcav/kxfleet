import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState, Input, Label,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { setupApi, type PaymentTerm } from "../../../lib/ops/setup-api";
import { useOsAccess } from "../../modulos/os/os-data";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { ErrorState, PageHeader, PageSkeleton } from "../../shared/states";
import { reportSetupError } from "./report-error";

const KEY = ["setup-payment-terms"] as const;

function TermDialog({ open, term, onClose }: { open: boolean; term: PaymentTerm | null; onClose(): void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      {open ? <TermForm key={term?.id ?? "nova"} term={term} onClose={onClose} /> : null}
    </Dialog>
  );
}

function TermForm({ term, onClose }: { term: PaymentTerm | null; onClose(): void }) {
  const queryClient = useQueryClient();
  const [code, setCode] = useState(term?.code ?? "");
  const [description, setDescription] = useState(term?.description ?? "");
  const save = useMutation({
    mutationFn: () => {
      const input = { code: code.trim(), description: description.trim() };
      return term ? setupApi.updatePaymentTerm(term.id, input) : setupApi.createPaymentTerm(input);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: KEY });
      notify.success(term ? "Condição atualizada com sucesso." : "Condição cadastrada com sucesso.");
      onClose();
    },
    onError: (error) => reportSetupError(error, "Não foi possível salvar a condição de pagamento."),
  });
  const valid = code.trim() !== "" && description.trim() !== "";
  return (
    <>
      <DialogContent>
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (valid) save.mutate(); }}>
          <DialogHeader>
            <DialogTitle>{term ? "Editar condição de pagamento" : "Nova condição de pagamento"}</DialogTitle>
            <DialogDescription>O código e a descrição aparecem para a oficina ou o distribuidor ao responder uma cotação.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="term-code">Código *</Label>
            <Input id="term-code" value={code} maxLength={40} placeholder="Ex: 30D" onChange={(event) => setCode(event.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="term-description">Descrição *</Label>
            <Input id="term-description" value={description} maxLength={200} placeholder="Ex: 30 dias após a entrega" onChange={(event) => setDescription(event.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={!valid || save.isPending}>{save.isPending ? "Salvando…" : "Salvar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </>
  );
}

/** Condições de Pagamento: lista simples de código e descrição. */
export function PaymentTermsPage() {
  const queryClient = useQueryClient();
  const access = useOsAccess();
  const canEdit = access.isAdmin;
  const list = useQuery({ queryKey: KEY, queryFn: setupApi.paymentTerms });
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<PaymentTerm | null>(null);
  const [removing, setRemoving] = useState<PaymentTerm | null>(null);
  const remove = useMutation({
    mutationFn: (term: PaymentTerm) => setupApi.deletePaymentTerm(term.id),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: KEY }); setRemoving(null); notify.success("Condição excluída com sucesso."); },
    onError: (error) => { setRemoving(null); reportSetupError(error, "Não foi possível excluir a condição."); },
  });

  if (list.isPending || access.loading) return <PageSkeleton cards={1} />;
  if (list.error || !list.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Condições de Pagamento" />
        <ErrorState error={list.error ?? new Error("lista")} onRetry={() => void list.refetch()} />
      </div>
    );
  }
  const items = list.data.items;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Condições de Pagamento"
        description="Lista de condições de pagamento que a oficina ou o distribuidor pode escolher ao responder uma cotação."
        actions={canEdit ? <Button type="button" onClick={() => setCreating(true)}><Plus className="size-4" aria-hidden="true" />Nova condição</Button> : undefined}
      />
      {items.length === 0 ? (
        <EmptyState
          title="Nenhuma condição cadastrada"
          description="Cadastre as condições que você aceita, como à vista ou 30 dias."
          action={canEdit ? <Button type="button" onClick={() => setCreating(true)}>Cadastrar primeira condição</Button> : undefined}
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Código</TableHead>
              <TableHead>Descrição</TableHead>
              {canEdit ? <TableHead className="w-24"><span className="sr-only">Ações</span></TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((term) => (
              <TableRow key={term.id}>
                <TableCell className="font-mono">{term.code}</TableCell>
                <TableCell>{term.description}</TableCell>
                {canEdit ? (
                  <TableCell className="text-right">
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Editar ${term.code}`} onClick={() => setEditing(term)}><Pencil className="size-4" /></Button>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Excluir ${term.code}`} onClick={() => setRemoving(term)}><Trash2 className="size-4" /></Button>
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <TermDialog open={creating || editing !== null} term={editing} onClose={() => { setCreating(false); setEditing(null); }} />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => { if (!open) setRemoving(null); }}
        title={`Excluir a condição ${removing?.code ?? ""}?`}
        description="Ela deixa de ser oferecida nas próximas cotações. Cotações já respondidas continuam como estão."
        confirmLabel="Excluir"
        pending={remove.isPending}
        onConfirm={() => { if (removing) remove.mutate(removing); }}
      />
    </div>
  );
}
