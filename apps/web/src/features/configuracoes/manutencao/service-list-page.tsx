import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Search, Trash2 } from "lucide-react";
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState, Input, Label,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { setupApi, type CatalogService } from "../../../lib/ops/setup-api";
import { useOsAccess } from "../../modulos/os/os-data";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { ErrorState, PageHeader, PageSkeleton } from "../../shared/states";
import { reportSetupError } from "./report-error";

const NONE = "none";

function ServiceDialog({ open, service, onClose }: { open: boolean; service: CatalogService | null; onClose(): void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      {open ? <ServiceForm key={service?.id ?? "novo"} service={service} onClose={onClose} /> : null}
    </Dialog>
  );
}

function ServiceForm({ service, onClose }: { service: CatalogService | null; onClose(): void }) {
  const queryClient = useQueryClient();
  const categories = useQuery({ queryKey: ["setup-os-categories"], queryFn: () => setupApi.categories(true) });
  const [name, setName] = useState(service?.name ?? "");
  const [description, setDescription] = useState(service?.description ?? "");
  const [categoryId, setCategoryId] = useState(service?.category_id || NONE);

  const save = useMutation({
    mutationFn: () => {
      const input = { name: name.trim(), description: description.trim(), category_id: categoryId === NONE ? null : categoryId };
      return service ? setupApi.updateService(service.id, input) : setupApi.createService(input);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["setup-services"] });
      notify.success(service ? "Serviço atualizado com sucesso." : "Serviço cadastrado com sucesso.");
      onClose();
    },
    onError: (error) => reportSetupError(error, service ? "Não foi possível atualizar o serviço." : "Não foi possível cadastrar o serviço."),
  });

  return (
    <>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(event) => { event.preventDefault(); if (name.trim() !== "") save.mutate(); }}
        >
          <DialogHeader>
            <DialogTitle>{service ? "Editar serviço" : "Novo serviço"}</DialogTitle>
            <DialogDescription>Identificação do serviço.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="service-name">Nome do serviço *</Label>
            <Input id="service-name" value={name} maxLength={120} placeholder="Ex: Troca de óleo do motor" onChange={(event) => setName(event.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="service-description">Descrição</Label>
            <Input id="service-description" value={description} maxLength={500} onChange={(event) => setDescription(event.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="service-category">Categoria</Label>
            {(categories.data?.items.length ?? 0) === 0 && !categories.isPending ? (
              <p className="text-sm text-muted-foreground">Nenhuma categoria configurada</p>
            ) : (
              <Select value={categoryId} onValueChange={setCategoryId}>
                <SelectTrigger id="service-category" className="w-full"><SelectValue placeholder="Selecione a categoria" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Sem categoria</SelectItem>
                  {(categories.data?.items ?? []).map((category) => <SelectItem key={category.id} value={category.id}>{category.name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={name.trim() === "" || save.isPending}>{save.isPending ? "Salvando..." : "Salvar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </>
  );
}

/** Lista de Serviços: catálogo de serviços da empresa. */
export function ServiceListPage() {
  const queryClient = useQueryClient();
  const access = useOsAccess();
  const canEdit = access.isAdmin;
  const [typed, setTyped] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const handle = window.setTimeout(() => setTerm(typed.trim()), 300);
    return () => window.clearTimeout(handle);
  }, [typed]);

  const list = useQuery({ queryKey: ["setup-services", term], queryFn: () => setupApi.services(term), placeholderData: keepPreviousData });
  const [editing, setEditing] = useState<CatalogService | null>(null);
  const [creating, setCreating] = useState(false);
  const [removing, setRemoving] = useState<CatalogService | null>(null);

  const remove = useMutation({
    mutationFn: (service: CatalogService) => setupApi.deleteService(service.id),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["setup-services"] }); setRemoving(null); notify.success("Serviço excluído com sucesso."); },
    onError: (error) => { setRemoving(null); reportSetupError(error, "Não foi possível excluir o serviço."); },
  });

  if (list.isPending || access.loading) return <PageSkeleton cards={2} />;
  if (list.error || !list.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Lista de Serviços" />
        <ErrorState error={list.error ?? new Error("lista")} onRetry={() => void list.refetch()} title="Não foi possível carregar os serviços." />
      </div>
    );
  }

  const items = list.data.items;
  const firstUse = items.length === 0 && term === "";
  return (
    <div className="space-y-6">
      <PageHeader
        title="Lista de Serviços"
        description="Gerencie a lista de serviços disponíveis para as operações de manutenção."
        actions={canEdit ? <Button type="button" onClick={() => setCreating(true)}><Plus className="size-4" aria-hidden="true" />Novo serviço</Button> : undefined}
      />

      {firstUse ? (
        <EmptyState
          title="Nenhum serviço cadastrado"
          description={canEdit ? "Você ainda não possui serviços cadastrados. Cadastre o primeiro pelo formulário." : "Ainda não há serviços cadastrados. O administrador da empresa pode cadastrá-los."}
          action={canEdit ? <Button type="button" onClick={() => setCreating(true)}>Cadastrar primeiro serviço</Button> : undefined}
        />
      ) : (
        <>
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden="true" />
            <Label htmlFor="service-search" className="sr-only">Buscar por nome</Label>
            <Input id="service-search" className="pl-8" placeholder="Buscar por nome" value={typed} onChange={(event) => setTyped(event.target.value)} />
          </div>
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum resultado encontrado.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome do serviço</TableHead>
                  <TableHead>Descrição</TableHead>
                  <TableHead>Categoria</TableHead>
                  {canEdit ? <TableHead className="sticky right-0 z-10 w-24 bg-background shadow-[-1px_0_0_0_var(--border)]"><span className="sr-only">Ações</span></TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((service) => (
                  <TableRow key={service.id} className="group">
                    <TableCell className="font-medium">
                      <span className="block max-w-56 truncate md:max-w-72" title={service.name}>{service.name}</span>
                    </TableCell>
                    <TableCell>
                      <span className="block max-w-xs truncate md:max-w-md" title={service.description || undefined}>{service.description || "—"}</span>
                    </TableCell>
                    <TableCell>{service.category_name || "—"}</TableCell>
                    {canEdit ? (
                      <TableCell className="sticky right-0 z-10 bg-background text-right shadow-[-1px_0_0_0_var(--border)] group-hover:bg-muted">
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Editar ${service.name}`} onClick={() => setEditing(service)}><Pencil className="size-4" /></Button>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Excluir ${service.name}`} onClick={() => setRemoving(service)}><Trash2 className="size-4" /></Button>
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </>
      )}

      <ServiceDialog open={creating || editing !== null} service={editing} onClose={() => { setCreating(false); setEditing(null); }} />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => { if (!open) setRemoving(null); }}
        title={`Tem certeza que deseja excluir o serviço ${removing?.name ?? ""}?`}
        description="Esta ação não pode ser desfeita e pode afetar registros já vinculados a este serviço."
        confirmLabel="Excluir"
        pending={remove.isPending}
        onConfirm={() => { if (removing) remove.mutate(removing); }}
      />
    </div>
  );
}
