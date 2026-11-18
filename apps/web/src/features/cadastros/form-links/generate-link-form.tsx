import { useId, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, DialogFooter, Input, Label, Switch } from "ui";
import { ApiError } from "../../../lib/api";
import type { Vehicle } from "../../shared/api";
import { friendlyError } from "../../shared/errors";
import { notify } from "../../shared/notify";
import { formLinksApi } from "./form-link-api";
import {
  buildCreateBody, codeSwitchEnabled, EMPTY_LINK_FORM, fieldFromServer, linkFormError, MAX_EXPIRY_DAYS, MAX_NOTE_LENGTH, type CreatedFormLink,
  type LinkFormField, type LinkFormValues,
} from "./form-link-logic";
import { VehiclePicker } from "./vehicle-picker";

interface Props {
  templateId: string;
  templateName: string;
  onCreated(link: CreatedFormLink): void;
  onCancel(): void;
}

/** Formulário "Gerar link de preenchimento": ativo, e-mail, código por e-mail, validade e nota interna. */
export function GenerateLinkForm({ templateId, templateName, onCreated, onCancel }: Props) {
  const queryClient = useQueryClient();
  const ids = { email: useId(), days: useId(), note: useId(), code: useId(), error: useId() };
  const [vehicle, setVehicle] = useState<Vehicle>();
  const [values, setValues] = useState<LinkFormValues>(EMPTY_LINK_FORM);
  const [problem, setProblem] = useState<{ field?: LinkFormField; message: string }>();
  const set = (patch: Partial<LinkFormValues>) => { setValues((previous) => ({ ...previous, ...patch })); setProblem(undefined); };

  const create = useMutation({
    mutationFn: (body: ReturnType<typeof buildCreateBody>) => formLinksApi.create(templateId, body),
    onSuccess: (link) => {
      void queryClient.invalidateQueries({ queryKey: ["form-links", templateId] });
      notify.success(`Link de preenchimento de “${templateName}” criado para o ativo ${link.vehicle_plate ?? ""}.`.replace(" .", "."));
      onCreated(link);
    },
    onError: (error) => {
      const first = error instanceof ApiError ? error.problem?.errors?.[0] : undefined;
      const field = fieldFromServer(first?.field);
      setProblem({ field, message: friendlyError(error, { fallback: "Não foi possível gerar o link.", keepDetail: true }) });
    },
  });

  const emailOk = codeSwitchEnabled(values.email);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const invalid = linkFormError({ ...values, vehicleId: vehicle?.id });
    if (invalid) { setProblem(invalid); return; }
    create.mutate(buildCreateBody({ ...values, vehicleId: vehicle?.id }));
  };
  const invalid = (field: LinkFormField) => problem?.field === field;

  return <form className="space-y-4" noValidate onSubmit={submit}>
    <VehiclePicker selected={vehicle} onSelect={(next) => { setVehicle(next); set({ vehicleId: next?.id }); }} invalid={invalid("vehicle")} describedBy={problem ? ids.error : undefined} />
    <div>
      <Label htmlFor={ids.email}>E-mail de quem vai responder <span className="font-normal text-muted-foreground">(opcional)</span></Label>
      <Input id={ids.email} type="email" className="mt-2" autoComplete="off" placeholder="oficina@exemplo.com.br" value={values.email} aria-invalid={invalid("email") || undefined}
        onChange={(event) => { const email = event.target.value; set({ email, requireCode: codeSwitchEnabled(email) ? values.requireCode : false }); }} />
    </div>
    <div className="flex items-start gap-3">
      <Switch id={ids.code} checked={values.requireCode && emailOk} disabled={!emailOk} onCheckedChange={(requireCode) => set({ requireCode })} aria-describedby={`${ids.code}-help`} />
      <div><Label htmlFor={ids.code}>Exigir código por e-mail</Label>
        <p id={`${ids.code}-help`} className="mt-1 text-sm text-muted-foreground">{emailOk ? "Quem abrir o link precisa digitar um código de 6 números enviado a esse e-mail." : "Informe o e-mail acima para poder exigir o código."}</p></div>
    </div>
    <div>
      <Label htmlFor={ids.days}>Validade do link (em dias)</Label>
      <Input id={ids.days} className="mt-2 w-32" inputMode="numeric" value={values.days} aria-invalid={invalid("days") || undefined} aria-describedby={`${ids.days}-help`} onChange={(event) => set({ days: event.target.value.replace(/\D/g, "").slice(0, 3) })} />
      <p id={`${ids.days}-help`} className="mt-1 text-sm text-muted-foreground">De 1 a {MAX_EXPIRY_DAYS} dias. Depois disso o link deixa de funcionar.</p>
    </div>
    <div>
      <Label htmlFor={ids.note}>Nota interna <span className="font-normal text-muted-foreground">(opcional, só a sua equipe vê)</span></Label>
      <Input id={ids.note} className="mt-2" maxLength={MAX_NOTE_LENGTH} placeholder="Ex.: Oficina do João" value={values.note} aria-invalid={invalid("note") || undefined} onChange={(event) => set({ note: event.target.value })} />
    </div>
    {problem ? <p id={ids.error} role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{problem.message}</p> : null}
    <DialogFooter>
      <Button type="button" variant="outline" onClick={onCancel}>Cancelar</Button>
      <Button type="submit" disabled={create.isPending}>{create.isPending ? "Gerando…" : "Gerar link"}</Button>
    </DialogFooter>
  </form>;
}
