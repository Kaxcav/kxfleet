import { useId, type ReactNode } from "react";
import { Truck } from "lucide-react";
import { Button, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "ui";
import { headerFieldsOf, type ResponderField } from "./header";
import { BIG_BUTTON, ErrorNote, FillCard } from "./layout";
import type { FillSession } from "./use-fill-session";
import type { HeaderField, PublicReadyForm } from "./types";

interface Props {
  form: PublicReadyForm;
  session: FillSession;
}

function Field({ id, label, optional, children }: { id: string; label: string; optional?: boolean; children: ReactNode }) {
  return <div>
    <Label htmlFor={id} className="text-base">{label}{optional ? <span className="font-normal text-muted-foreground"> (opcional)</span> : null}</Label>
    <div className="mt-2">{children}</div>
  </div>;
}

function HeaderFieldInput({ field, value, onChange, invalid }: { field: HeaderField; value: string; onChange(value: string): void; invalid: boolean }) {
  const id = useId();
  const optional = field.required === false;
  return <Field id={id} label={field.label} optional={optional}>
    {field.choice_list
      ? <Select value={value || undefined} onValueChange={onChange}>
        <SelectTrigger id={id} aria-invalid={invalid || undefined} className="h-14 w-full bg-background text-base"><SelectValue placeholder="Escolha uma opção" /></SelectTrigger>
        <SelectContent>{(field.options ?? []).map((option) => <SelectItem key={option} value={option} className="py-3 text-base">{option}</SelectItem>)}</SelectContent>
      </Select>
      : <Input id={id} value={value} aria-invalid={invalid || undefined} className="h-14 text-base" onChange={(event) => onChange(event.target.value)} />}
  </Field>;
}

/** Antes de começar: empresa, formulário, ativo, campos de cabeçalho e quem está respondendo. */
export function StartScreen({ form, session }: Props) {
  const nameId = useId();
  const emailId = useId();
  const phoneId = useId();
  const fields = headerFieldsOf(form.form.schema, form.header_fields);
  const error = session.startError;
  const fieldError = (field: ResponderField) => error?.field === field;
  const setResponder = (patch: Partial<typeof session.responder>) => session.setResponder({ ...session.responder, ...patch });

  return <FillCard className="my-auto">
    <p className="text-sm font-medium text-muted-foreground">{form.company.name}</p>
    <h1 className="mt-1 break-words text-2xl font-semibold leading-tight">{form.form.name}</h1>
    <div className="mt-4 flex items-start gap-3 rounded-lg bg-muted p-3">
      <Truck className="mt-0.5 size-6 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div><p className="text-sm text-muted-foreground">Este formulário é sobre o ativo</p>
        <p className="font-mono text-xl font-semibold">{form.asset.plate}</p>
        {form.asset.description ? <p className="text-base">{form.asset.description}</p> : null}</div>
    </div>
    <form className="mt-5 space-y-4" noValidate onSubmit={(event) => { event.preventDefault(); session.start(); }}>
      {fields.length > 0 ? <fieldset className="space-y-4">
        <legend className="mb-1 text-base font-semibold">Dados do formulário</legend>
        {fields.map((field) => <HeaderFieldInput key={field.code} field={field} value={session.headerValues[field.code] ?? ""} invalid={error?.field === "header" && error.code === field.code} onChange={(value) => session.setHeaderValue(field.code, value)} />)}
      </fieldset> : null}
      <fieldset className="space-y-4">
        <legend className="mb-1 text-base font-semibold">Quem está respondendo</legend>
        <Field id={nameId} label="Seu nome">
          <Input id={nameId} value={session.responder.name} autoComplete="name" required maxLength={120} aria-invalid={fieldError("name") || undefined} aria-describedby={fieldError("name") ? "start-error" : undefined} className="h-14 text-base" onChange={(event) => setResponder({ name: event.target.value })} />
        </Field>
        <Field id={emailId} label="E-mail" optional>
          <Input id={emailId} type="email" inputMode="email" autoComplete="email" value={session.responder.email} aria-invalid={fieldError("email") || undefined} aria-describedby={fieldError("email") ? "start-error" : undefined} className="h-14 text-base" onChange={(event) => setResponder({ email: event.target.value })} />
        </Field>
        <Field id={phoneId} label="Telefone" optional>
          <Input id={phoneId} type="tel" inputMode="tel" autoComplete="tel" maxLength={30} placeholder="(11) 91234-5678" value={session.responder.phone} aria-invalid={fieldError("phone") || undefined} aria-describedby={fieldError("phone") ? "start-error" : undefined} className="h-14 text-base" onChange={(event) => setResponder({ phone: event.target.value })} />
        </Field>
      </fieldset>
      {error ? <ErrorNote id="start-error">{error.message}</ErrorNote> : null}
      <Button type="submit" className={`${BIG_BUTTON} w-full`}>Começar</Button>
    </form>
  </FillCard>;
}
