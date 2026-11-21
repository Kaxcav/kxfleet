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
import { CnhFilesField } from "./cnh-files-field";
import { condutoresApi, registriesQueryKey, uploadCnhFiles, type RegistriesData } from "./condutores-api";
import {
  DRIVER_STATUS_LABELS,
  fieldForServerMessage,
  formatCpfInput,
  initialDriverForm,
  NO_UNIT_VALUE,
  resolveInitialUnitId,
  toDriverWritePayload,
  validateDriverFormFields,
  type DriverFormField,
  type DriverFormValues,
  type DriverStatus,
} from "./condutores-logic";

type FieldErrors = Partial<Record<DriverFormField, string>>;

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
  const [errors, setErrors] = useState<FieldErrors>({});
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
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
    mutationFn: async () => {
      const payload = toDriverWritePayload(form, effectiveUnitId, mode);
      if (driver) return { saved: await condutoresApi.update(driver.id, payload), filesFailed: false };
      const created = await condutoresApi.create(payload);
      if (queuedFiles.length === 0) return { saved: created, filesFailed: false };
      try {
        await uploadCnhFiles(created.id, queuedFiles);
        return { saved: created, filesFailed: false };
      } catch {
        return { saved: created, filesFailed: true };
      }
    },
    onSuccess: ({ saved, filesFailed }) => {
      queryClient.setQueryData<RegistriesData>(registriesQueryKey, (current) => {
        if (!current) return current;
        const nextDrivers = driver
          ? current.drivers.map((item) => (item.id === saved.id ? saved : item))
          : [saved, ...current.drivers];
        return { ...current, drivers: nextDrivers };
      });
      void queryClient.invalidateQueries({ queryKey: registriesQueryKey });
      notify.success(driver ? `Condutor ${saved.name} atualizado.` : `Condutor ${saved.name} cadastrado.`);
      if (filesFailed) {
        notify.error(
          new Error("arquivos da CNH"),
          "O condutor foi cadastrado, mas os arquivos da CNH não foram enviados. Abra o condutor em Editar e envie de novo.",
        );
      }
      onClose();
    },
    onError: (error) => {
      const fallback = driver
        ? "Não foi possível salvar as alterações do condutor."
        : "Não foi possível cadastrar o condutor.";
      const message = friendlyError(error, { fallback, keepDetail: true });
      const field = fieldForServerMessage(message);
      if (field) {
        setErrors({ [field]: message });
        setValidation("");
      } else {
        setValidation(message);
      }
      notify.error(error, fallback);
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = validateDriverFormFields(form, mode);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setValidation("Confira os campos destacados.");
      return;
    }
    setValidation("");
    saveMutation.mutate();
  };

  const setField = <K extends keyof DriverFormValues>(key: K, value: DriverFormValues[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (key in errors) setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const invalid = (field: DriverFormField) =>
    errors[field] ? { "aria-invalid": true, "aria-describedby": `driver-form-${field}-error` } : {};
  const fieldError = (field: DriverFormField) =>
    errors[field] ? (
      <p id={`driver-form-${field}-error`} className="mt-1 text-xs text-status-fail" role="alert">
        {errors[field]}
      </p>
    ) : null;

  const statusOptions: DriverStatus[] =
    driver?.status === "blocked" ? ["active", "inactive", "blocked"] : ["active", "inactive"];

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saveMutation.isPending) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Editar condutor" : "Novo condutor"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Atualize os dados do condutor e a habilitação (CNH). O CPF e o RG completos nunca são exibidos."
              : "Cadastre o condutor e a habilitação (CNH) dele. O CPF e o RG são guardados protegidos."}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" noValidate onSubmit={submit}>
          {validation ? <p className="text-sm text-status-fail" role="alert">{validation}</p> : null}
          <div>
            <Label htmlFor="driver-form-name">Nome</Label>
            <Input
              id="driver-form-name"
              className="mt-2"
              aria-required="true"
              {...invalid("name")}
              value={form.name}
              onChange={(event) => setField("name", event.target.value)}
            />
            {fieldError("name")}
          </div>
          <div>
            <Label htmlFor="driver-form-email">E-mail</Label>
            <Input
              id="driver-form-email"
              className="mt-2"
              type="email"
              autoComplete="off"
              aria-required="true"
              {...invalid("email")}
              value={form.email}
              onChange={(event) => setField("email", event.target.value)}
            />
            <p className="mt-1 text-xs text-muted-foreground">Ex: nome@email.com</p>
            {fieldError("email")}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="driver-form-phone">Celular</Label>
              <Input
                id="driver-form-phone"
                className="mt-2"
                type="tel"
                value={form.phone}
                onChange={(event) => setField("phone", event.target.value)}
              />
              <p className="mt-1 text-xs text-muted-foreground">Ex. (11) 99999-9999</p>
            </div>
            <div>
              <Label htmlFor="driver-form-whatsapp">WhatsApp</Label>
              <Input
                id="driver-form-whatsapp"
                className="mt-2"
                type="tel"
                value={form.whatsapp}
                onChange={(event) => setField("whatsapp", event.target.value)}
              />
              <p className="mt-1 text-xs text-muted-foreground">Ex. (11) 99999-9999</p>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="driver-form-cpf">CPF</Label>
              <Input
                id="driver-form-cpf"
                className="mt-2 font-mono"
                aria-required={!isEdit}
                {...invalid("cpf")}
                inputMode="numeric"
                autoComplete="off"
                maxLength={14}
                value={form.cpf}
                onChange={(event) => setField("cpf", formatCpfInput(event.target.value))}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Ex: 000.000.000-00.{" "}
                {isEdit
                  ? `Deixe em branco para manter o CPF atual${driver?.cpf_masked ? ` (${driver.cpf_masked})` : ""}.`
                  : "Depois de salvo, só aparecem alguns dígitos."}
              </p>
              {fieldError("cpf")}
            </div>
            <div>
              <Label htmlFor="driver-form-rg">RG</Label>
              <Input
                id="driver-form-rg"
                className="mt-2 font-mono"
                autoComplete="off"
                maxLength={20}
                {...invalid("rg")}
                value={form.rg}
                onChange={(event) => setField("rg", event.target.value)}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Ex: 00.000.000-0.{" "}
                {isEdit && driver?.rg_masked
                  ? `Deixe em branco para manter o RG atual (${driver.rg_masked}).`
                  : "Depois de salvo, só aparecem os 2 últimos caracteres."}
              </p>
              {fieldError("rg")}
            </div>
          </div>
          <div>
            <Label htmlFor="driver-form-address">Endereço</Label>
            <Input
              id="driver-form-address"
              className="mt-2"
              autoComplete="off"
              value={form.address}
              onChange={(event) => setField("address", event.target.value)}
            />
            <p className="mt-1 text-xs text-muted-foreground">Rua, número, bairro, cidade, estado</p>
          </div>
          <div>
            <Label htmlFor="driver-form-complement">Complemento</Label>
            <Input
              id="driver-form-complement"
              className="mt-2"
              autoComplete="off"
              value={form.address_complement}
              onChange={(event) => setField("address_complement", event.target.value)}
            />
            <p className="mt-1 text-xs text-muted-foreground">Ex: Bloco 1, Apto. 1</p>
          </div>
          <CnhFilesField driverId={driver?.id} queued={queuedFiles} onQueuedChange={setQueuedFiles} />
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <Label htmlFor="driver-form-expiry">Validade da CNH</Label>
              <Input
                id="driver-form-expiry"
                className="mt-2"
                aria-required={!isEdit}
                {...invalid("cnh_expires_at")}
                type="date"
                value={form.cnh_expires_at}
                onChange={(event) => setField("cnh_expires_at", event.target.value)}
              />
              {fieldError("cnh_expires_at")}
            </div>
            <div>
              <Label htmlFor="driver-form-cnh">Número da CNH</Label>
              <Input
                id="driver-form-cnh"
                className="mt-2 font-mono"
                aria-required={!isEdit}
                {...invalid("cnh_number")}
                inputMode="numeric"
                maxLength={11}
                value={form.cnh_number}
                onChange={(event) => setField("cnh_number", event.target.value.replace(/\D/g, "").slice(0, 11))}
              />
              {fieldError("cnh_number")}
            </div>
            <div>
              <Label htmlFor="driver-form-category">Categoria da CNH</Label>
              <Select value={form.cnh_category} onValueChange={(cnh_category) => setField("cnh_category", cnh_category)}>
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
          </div>
          <div className={`grid gap-4 ${isEdit ? "sm:grid-cols-2" : "sm:grid-cols-1"}`}>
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
            {isEdit ? (
              <div>
                <Label htmlFor="driver-form-status">Situação</Label>
                <Select value={form.status} onValueChange={(status) => setField("status", status as DriverStatus)}>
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
