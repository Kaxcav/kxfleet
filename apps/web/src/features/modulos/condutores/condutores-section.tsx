import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { MoreVertical, Pencil, Plus, Trash2, UserRoundX, UsersRound } from "lucide-react";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox,
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
  EmptyState, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { bootstrapQueryOptions } from "../../../lib/auth";
import type { DriverRecord } from "../../../lib/ops-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { friendlyError } from "../../shared/errors";
import { plural } from "../../shared/labels";
import { DRIVER_ANONYMIZE_DESCRIPTION, isTenantAdmin } from "../../shared/lgpd-anonymize";
import { notify } from "../../shared/notify";
import { formatDate } from "../../shared/states";
import { condutoresApi, registriesQueryKey, type RegistriesData } from "./condutores-api";
import {
  canAnonymizeDriver,
  classifyCnhExpiry,
  DRIVER_STATUS_LABELS,
  summarizeBulkDelete,
  type BulkDeleteOutcome,
} from "./condutores-logic";
import { DriverFormDialog } from "./driver-dialog";

function CnhExpiryCell({ expiresAt }: { expiresAt: string }) {
  const state = classifyCnhExpiry(expiresAt);
  if (state.status === "empty") {
    return <span className="text-muted-foreground">--</span>;
  }
  const formatted = <time dateTime={expiresAt}>{formatDate(expiresAt)}</time>;
  if (state.status === "expired") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        {formatted}
        <Badge variant="destructive">Vencida</Badge>
      </div>
    );
  }
  if (state.status === "expiring_soon") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        {formatted}
        <Badge variant="outline" className="border-status-warn/50 bg-status-warn/15 text-foreground">
          {state.badgeLabel}
        </Badge>
      </div>
    );
  }
  return formatted;
}

export function CondutoresSection({
  drivers,
  onNewDriver,
}: {
  drivers: DriverRecord[];
  onNewDriver(): void;
}) {
  const queryClient = useQueryClient();
  const search = useSearch({ strict: false });
  const { data: bootstrap } = useQuery(bootstrapQueryOptions(search.tenant));
  const isAdmin = isTenantAdmin(bootstrap);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingDriver, setEditingDriver] = useState<DriverRecord | null>(null);
  const [deletingDriver, setDeletingDriver] = useState<DriverRecord | null>(null);
  const [anonymizingDriver, setAnonymizingDriver] = useState<DriverRecord | null>(null);
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);

  const selectedDrivers = useMemo(() => {
    const idSet = new Set(selectedIds);
    return drivers.filter((driver) => idSet.has(driver.id));
  }, [drivers, selectedIds]);

  const selectedSet = useMemo(() => new Set(selectedDrivers.map((item) => item.id)), [selectedDrivers]);
  const allSelected = drivers.length > 0 && selectedDrivers.length === drivers.length;
  const noneSelected = selectedDrivers.length === 0;

  const toggleOne = (id: string, checked: boolean) => {
    setSelectedIds((current) =>
      checked ? Array.from(new Set([...current, id])) : current.filter((item) => item !== id),
    );
  };

  const toggleAll = (checked: boolean) => {
    setSelectedIds(checked ? drivers.map((driver) => driver.id) : []);
  };

  const deleteSingle = useMutation({
    mutationFn: (target: DriverRecord) => condutoresApi.remove(target.id),
    onSuccess: (_, target) => {
      queryClient.setQueryData<RegistriesData>(registriesQueryKey, (current) =>
        current ? { ...current, drivers: current.drivers.filter((item) => item.id !== target.id) } : current,
      );
      setSelectedIds((current) => current.filter((id) => id !== target.id));
      setDeletingDriver(null);
      void queryClient.invalidateQueries({ queryKey: registriesQueryKey });
      notify.success(`Condutor ${target.name} excluído.`);
    },
    onError: (error) => {
      setDeletingDriver(null);
      notify.error(error, "Não foi possível excluir o condutor.");
    },
  });

  const anonymizeDriver = useMutation({
    mutationFn: (target: DriverRecord) => condutoresApi.anonymize(target.id, target.name),
    onSuccess: (result, target) => {
      queryClient.setQueryData<RegistriesData>(registriesQueryKey, (current) =>
        current
          ? {
              ...current,
              drivers: current.drivers.map((item) =>
                item.id === target.id
                  ? {
                      ...item,
                      name: result.anonymized_name,
                      email: "",
                      phone: "",
                      whatsapp: "",
                      address: "",
                      address_complement: "",
                      cpf_masked: "",
                      rg_masked: "",
                      cnh_number: "",
                      cnh_category: "",
                      cnh_expires_at: "",
                      status: "inactive",
                    }
                  : item,
              ),
            }
          : current,
      );
      setAnonymizingDriver(null);
      void queryClient.invalidateQueries({ queryKey: registriesQueryKey });
      notify.success(`Condutor anonimizado como ${result.anonymized_name}.`);
    },
    onError: (error) => {
      notify.error(error, "Não foi possível anonimizar o condutor.");
    },
  });

  const deleteBulk = useMutation({
    mutationFn: async (targets: DriverRecord[]): Promise<BulkDeleteOutcome[]> => {
      const outcomes: BulkDeleteOutcome[] = [];
      for (const target of targets) {
        try {
          await condutoresApi.remove(target.id);
          outcomes.push({ id: target.id, name: target.name, ok: true });
        } catch (error) {
          outcomes.push({
            id: target.id,
            name: target.name,
            ok: false,
            reason: friendlyError(error, { fallback: "Não foi possível excluir.", keepDetail: true }),
          });
        }
      }
      return outcomes;
    },
    onSuccess: (outcomes) => {
      const removedIds = new Set(outcomes.filter((item) => item.ok).map((item) => item.id));
      if (removedIds.size > 0) {
        queryClient.setQueryData<RegistriesData>(registriesQueryKey, (current) =>
          current
            ? { ...current, drivers: current.drivers.filter((item) => !removedIds.has(item.id)) }
            : current,
        );
      }
      setSelectedIds((current) => current.filter((id) => !removedIds.has(id)));
      setBulkConfirmOpen(false);
      void queryClient.invalidateQueries({ queryKey: registriesQueryKey });

      const summary = summarizeBulkDelete(outcomes);
      if (summary.tone === "success") notify.success(summary.message);
      else if (summary.tone === "warning") notify.warning(summary.message);
      else notify.errorText(summary.message);
    },
  });

  return (
    <>
      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <UsersRound className="size-5" aria-hidden="true" />
              Condutores
            </CardTitle>
            <CardDescription className="mt-2">
              Habilitação (CNH) e checklists realizados de cada condutor.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {drivers.length === 0 ? (
            <EmptyState
              icon={UsersRound}
              title="Nenhum condutor cadastrado"
              description="Cadastre o primeiro condutor para acompanhar a validade da CNH e os checklists realizados."
              action={
                <Button onClick={onNewDriver}>
                  <Plus aria-hidden="true" />
                  Novo condutor
                </Button>
              }
            />
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Seleção de condutores">
                <span className="text-sm text-muted-foreground">
                  {noneSelected
                    ? "Marque condutores na tabela para excluir em lote."
                    : plural(selectedDrivers.length, "condutor selecionado", "condutores selecionados")}
                </span>
                <span title={noneSelected ? "Marque ao menos um condutor na tabela." : undefined}>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={noneSelected || deleteBulk.isPending}
                    onClick={() => setBulkConfirmOpen(true)}
                  >
                    <Trash2 aria-hidden="true" />
                    Excluir condutor
                  </Button>
                </span>
                <span title={noneSelected ? "Nenhum condutor marcado para limpar." : undefined}>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={noneSelected || deleteBulk.isPending}
                    onClick={() => setSelectedIds([])}
                  >
                    Limpar seleção
                  </Button>
                </span>
              </div>

              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <Checkbox
                        aria-label="Selecionar todos os condutores"
                        checked={allSelected}
                        onCheckedChange={(checked) => toggleAll(checked === true)}
                      />
                    </TableHead>
                    <TableHead>Nome</TableHead>
                    <TableHead>E-mail</TableHead>
                    <TableHead>CPF</TableHead>
                    <TableHead>CNH</TableHead>
                    <TableHead>Categoria</TableHead>
                    <TableHead>Validade da CNH</TableHead>
                    <TableHead>Checklists realizados</TableHead>
                    <TableHead>Situação</TableHead>
                    <TableHead className="w-12">
                      <span className="sr-only">Ações</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {drivers.map((driver) => (
                    <TableRow key={driver.id}>
                      <TableCell>
                        <Checkbox
                          aria-label={`Selecionar ${driver.name}`}
                          checked={selectedSet.has(driver.id)}
                          onCheckedChange={(checked) => toggleOne(driver.id, checked === true)}
                        />
                      </TableCell>
                      <TableCell>
                        <strong>{driver.name}</strong>
                        <span className="block text-xs text-muted-foreground">{driver.unit_name}</span>
                      </TableCell>
                      <TableCell className="text-sm">{driver.email || "--"}</TableCell>
                      <TableCell className="font-mono text-xs">{driver.cpf_masked || "--"}</TableCell>
                      <TableCell className="font-mono text-xs">{driver.cnh_number || "--"}</TableCell>
                      <TableCell>
                        {driver.cnh_category ? <Badge variant="outline">{driver.cnh_category}</Badge> : "--"}
                      </TableCell>
                      <TableCell>
                        <CnhExpiryCell expiresAt={driver.cnh_expires_at} />
                      </TableCell>
                      <TableCell className="font-mono tabular-nums">{driver.inspections_count}</TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            driver.status === "active"
                              ? "secondary"
                              : driver.status === "blocked"
                                ? "destructive"
                                : "outline"
                          }
                        >
                          {DRIVER_STATUS_LABELS[driver.status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={`Ações de ${driver.name}`}>
                              <MoreVertical aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => setEditingDriver(driver)}>
                              <Pencil aria-hidden="true" />
                              Editar
                            </DropdownMenuItem>
                            {isAdmin ? (
                              <DropdownMenuItem
                                disabled={!canAnonymizeDriver(driver, isAdmin)}
                                onSelect={() => setAnonymizingDriver(driver)}
                              >
                                <UserRoundX aria-hidden="true" />
                                Anonimizar
                              </DropdownMenuItem>
                            ) : null}
                            <DropdownMenuItem
                              variant="destructive"
                              onSelect={() => setDeletingDriver(driver)}
                            >
                              <Trash2 aria-hidden="true" />
                              Excluir
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {editingDriver ? (
        <DriverFormDialog driver={editingDriver} onClose={() => setEditingDriver(null)} />
      ) : null}

      <ConfirmDialog
        open={deletingDriver !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingDriver(null);
        }}
        title={deletingDriver ? `Excluir o condutor ${deletingDriver.name}?` : "Excluir condutor?"}
        description="O cadastro deste condutor será removido permanentemente. Esta ação não pode ser desfeita."
        confirmLabel="Excluir"
        pending={deleteSingle.isPending}
        onConfirm={() => {
          if (deletingDriver) {
            deleteSingle.mutate(deletingDriver);
          }
        }}
      />

      <ConfirmDialog
        open={anonymizingDriver !== null}
        onOpenChange={(open) => {
          if (!open) setAnonymizingDriver(null);
        }}
        variant="typed"
        confirmWord={anonymizingDriver?.name ?? ""}
        title={anonymizingDriver ? `Anonimizar ${anonymizingDriver.name}?` : "Anonimizar condutor?"}
        description={DRIVER_ANONYMIZE_DESCRIPTION}
        confirmLabel="Anonimizar"
        pending={anonymizeDriver.isPending}
        onConfirm={() => {
          if (anonymizingDriver) {
            anonymizeDriver.mutate(anonymizingDriver);
          }
        }}
      />

      <ConfirmDialog
        open={bulkConfirmOpen}
        onOpenChange={(open) => {
          if (!open) setBulkConfirmOpen(false);
        }}
        title={`Excluir ${plural(selectedDrivers.length, "condutor selecionado", "condutores selecionados")}?`}
        description="Cada condutor marcado será removido permanentemente. Esta ação não pode ser desfeita."
        confirmLabel="Excluir condutor"
        pending={deleteBulk.isPending}
        onConfirm={() => {
          if (selectedDrivers.length > 0) {
            deleteBulk.mutate(selectedDrivers);
          }
        }}
      />
    </>
  );
}
