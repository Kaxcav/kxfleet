import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Plus } from "lucide-react";
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "ui";
import { api } from "../../../lib/api";
import type { DriverRecord } from "../../../lib/ops-api";
import { unwrap } from "../../shared/api";
import { friendlyError } from "../../shared/errors";
import { notify } from "../../shared/notify";
import { CNH_CATEGORIES } from "../cadastros-utils";
import { condutoresApi, registriesQueryKey, type RegistriesData } from "./condutores-api";
import {
  DRIVER_STATUS_LABELS,
  formatCpfInput,
  initialDriverForm,
  NO_UNIT_VALUE,
  resolveInitialUnitId,
  toDriverWritePayload,
  validateDriverForm,
  type DriverFormValues,
  type DriverStatus,
} from "./condutores-logic";

export function DriverFormDialog({
  driver,
  onClose,
}: {
  driver?: DriverRecord | null;
  onClose(): void;
}) {
  const isEdit = Boolean(driver);
  const mode = isEdit ? "edit" : "create";
  const queryClient = useQueryClient();
  const [validation, setValidation] = useState("");
  const [form, setForm] = useState<DriverFormValues>(() => initialDriverForm(driver));
  const [unitChoice, setUnitChoice] = useState<string | null>(isEdit ? null : NO_UNIT_VALUE);

  const unitsQuery = useQuery({
    queryKey: ["cadastros-units"],
    queryFn: () => unwrap(api.GET("/units", { params: { query: { limit: 100 } } })),
  });
  const units = unitsQuery.data?.items ?? [];
  const effectiveUnitId = unitChoice ?? resolveInitialUnitId(driver?.unit_name, units);
  const waitingUnitLookup = isEdit && Boolean(driver?.unit_name) && unitsQuery.isPending && unitChoice === null;

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = toDriverWritePayload(form, effectiveUnitId, mode);
      return driver ? condutoresApi.update(driver.id, payload) : condutoresApi.create(payload);
    },
    onSuccess: (saved) => {
      queryClient.setQueryData<RegistriesData>(registriesQueryKey, (current) => {
        if (!current) return current;
        const nextDrivers = driver
          ? current.drivers.map((item) => (item.id === saved.id ? saved : item))
          : [saved, ...current.drivers];
        return { ...current, drivers: nextDrivers };
      });
      void queryClient.invalidateQueries({ queryKey: registriesQueryKey });
      notify.success(driver ? `Condutor ${saved.name} atualizado.` : `Condutor ${saved.name} cadastrado.`);
      onClose();
    },
    onError: (error) => {
      const fallback = driver
        ? "Não foi possível salvar as alterações do condutor."
        : "Não foi possível cadastrar o condutor.";
      setValidation(friendlyError(error, { fallback, keepDetail: true }));
      notify.error(error, fallback);
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const problem = validateDriverForm(form, mode);
    if (problem) {
      setValidation(problem);
      return;
    }
    setValidation("");
    saveMutation.mutate();
  };

  const statusOptions: DriverStatus[] =
    driver?.status === "blocked" ? ["active", "inactive", "blocked"] : ["active", "inactive"];

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saveMutation.isPending) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Editar condutor" : "Novo condutor"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Atualize os dados cadastrais e a habilitação (CNH) do condutor. O CPF completo nunca é exibido."
              : "Cadastre o condutor e a habilitação (CNH) dele. O CPF é guardado protegido."}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" noValidate onSubmit={submit}>
          {validation ? <p className="text-sm text-status-fail" role="alert">{validation}</p> : null}
          <div>
            <Label htmlFor="driver-form-name">Nome completo</Label>
            <Input
              id="driver-form-name"
              className="mt-2"
              aria-required="true"
              value={form.name}
              onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="driver-form-cpf">CPF</Label>
              <Input
                id="driver-form-cpf"
                className="mt-2 font-mono"
                aria-required={!isEdit}
                inputMode="numeric"
                autoComplete="off"
                maxLength={14}
                placeholder={isEdit ? "Deixe em branco para manter o CPF atual" : "000.000.000-00"}
                value={form.cpf}
                onChange={(event) => setForm((current) => ({ ...current, cpf: formatCpfInput(event.target.value) }))}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                {isEdit
                  ? `Deixe em branco para manter o CPF atual${driver?.cpf_masked ? ` (${driver.cpf_masked})` : ""}.`
                  : "Depois de salvo, só aparecem alguns dígitos."}
              </p>
            </div>
            <div>
              <Label htmlFor="driver-form-cnh">CNH</Label>
              <Input
                id="driver-form-cnh"
                className="mt-2 font-mono"
                aria-required={!isEdit}
                inputMode="numeric"
                maxLength={11}
                value={form.cnh_number}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    cnh_number: event.target.value.replace(/\D/g, "").slice(0, 11),
                  }))
                }
              />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="driver-form-category">Categoria da CNH</Label>
              <Select
                value={form.cnh_category}
                onValueChange={(cnh_category) => setForm((current) => ({ ...current, cnh_category }))}
              >
                <SelectTrigger id="driver-form-category" className="mt-2 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CNH_CATEGORIES.map((category) => (
                    <SelectItem key={category} value={category}>
                      {category}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="driver-form-expiry">Validade da CNH</Label>
              <Input
                id="driver-form-expiry"
                className="mt-2"
                aria-required={!isEdit}
                type="date"
                value={form.cnh_expires_at}
                onChange={(event) => setForm((current) => ({ ...current, cnh_expires_at: event.target.value }))}
              />
            </div>
          </div>
          <div className={`grid gap-4 ${isEdit ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
            <div>
              <Label htmlFor="driver-form-unit">Filial</Label>
              <Select value={effectiveUnitId} onValueChange={(next) => setUnitChoice(next)}>
                <SelectTrigger id="driver-form-unit" className="mt-2 w-full">
                  <SelectValue placeholder="Selecione a filial" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_UNIT_VALUE}>Sem filial</SelectItem>
                  {units.map((unit) => (
                    <SelectItem key={unit.id} value={unit.id}>
                      {unit.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label htmlFor="driver-form-phone">Telefone</Label>
              <Input
                id="driver-form-phone"
                className="mt-2"
                type="tel"
                placeholder="(11) 99999-0000"
                value={form.phone}
                onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))}
              />
            </div>
            {isEdit ? (
              <div>
                <Label htmlFor="driver-form-status">Situação</Label>
                <Select
                  value={form.status}
                  onValueChange={(status) => setForm((current) => ({ ...current, status: status as DriverStatus }))}
                >
                  <SelectTrigger id="driver-form-status" className="mt-2 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {statusOptions.map((status) => (
                      <SelectItem key={status} value={status}>
                        {DRIVER_STATUS_LABELS[status]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saveMutation.isPending}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saveMutation.isPending || waitingUnitLookup}>
              {isEdit ? <CheckCircle2 aria-hidden="true" /> : <Plus aria-hidden="true" />}
              {saveMutation.isPending
                ? isEdit
                  ? "Salvando…"
                  : "Cadastrando…"
                : isEdit
                  ? "Salvar alterações"
                  : "Cadastrar condutor"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
