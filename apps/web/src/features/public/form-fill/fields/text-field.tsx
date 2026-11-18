import { useRef } from "react";
import { CalendarDays } from "lucide-react";
import { Button, Input } from "ui";
import { EMAIL_DOMAINS, applyEmailDomain, plateText, showEmailDomains, textAnswer } from "../input-answers";
import { composeDateTime, fromInput, splitDateTime, toDisplay, maskDate, maskTime } from "../masks";
import type { FieldProps } from "./field-types";
import { Textarea } from "./textarea";

const PLATE_TYPES = new Set(["scan_code", "plate_chassis", "select_plate"]);

const PLACEHOLDERS: Record<string, string> = {
  email_address: "nome@email.com",
  select_plate: "Digite a placa (ex.: ABC1D23)",
  plate_chassis: "Digite a placa ou o chassi",
  scan_code: "Digite o código da etiqueta",
};

function MinHint({ min }: { min: number | undefined }) {
  return min === undefined ? null : <p className="mt-2 text-sm text-muted-foreground">Mínimo {min} caracteres</p>;
}

/** Campo de data (`dd/mm/aaaa`) com máscara e o calendário do aparelho. */
function DateInput({ id, value, onText, onIso, invalid, describedBy }: {
  id: string; value: string; onText(text: string): void; onIso(iso: string): void; invalid?: boolean; describedBy?: string;
}) {
  const picker = useRef<HTMLInputElement>(null);
  return <div className="flex gap-2">
    <Input id={id} inputMode="numeric" autoComplete="off" placeholder="dd/mm/aaaa" value={value} aria-invalid={invalid || undefined} aria-describedby={describedBy}
      className="h-14 flex-1 text-lg" onChange={(event) => onText(maskDate(event.target.value))} />
    <Button type="button" variant="outline" className="h-14 w-14 shrink-0" aria-label="Abrir o calendário" onClick={() => picker.current?.showPicker?.()}><CalendarDays className="size-6" aria-hidden="true" /></Button>
    <input ref={picker} type="date" tabIndex={-1} aria-hidden="true" className="pointer-events-none absolute size-0 opacity-0" onChange={(event) => { if (event.target.value) onIso(event.target.value); }} />
  </div>;
}

function DateTimeField({ item, answer, onChange, invalid, errorId }: FieldProps) {
  const parts = splitDateTime(answer?.valueText ?? "");
  const idBase = item.code;
  const set = (date: string, time: string) => onChange(textAnswer(composeDateTime(date, time)));
  return <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
    <div><label htmlFor={`${idBase}-date`} className="mb-2 block text-base">Data</label>
      <DateInput id={`${idBase}-date`} value={parts.date} invalid={invalid} describedBy={errorId} onText={(text) => set(text, parts.time)}
        onIso={(iso) => set(toDisplay("date_only", iso), parts.time)} /></div>
    <div><label htmlFor={`${idBase}-time`} className="mb-2 block text-base">Hora</label>
      <Input id={`${idBase}-time`} inputMode="numeric" autoComplete="off" placeholder="hh:mm" value={parts.time} aria-invalid={invalid || undefined}
        className="h-14 text-lg" onChange={(event) => set(parts.date, maskTime(event.target.value))} /></div>
  </div>;
}

function EmailField({ item, answer, onChange, invalid, errorId }: FieldProps) {
  const value = answer?.valueText ?? "";
  return <div>
    <Input id={item.code} type="text" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="email" placeholder={PLACEHOLDERS.email_address}
      value={value} aria-invalid={invalid || undefined} aria-describedby={errorId} className="h-14 text-lg" onChange={(event) => onChange(textAnswer(event.target.value.trim()))} />
    {showEmailDomains(value) ? <div className="mt-3 flex flex-wrap gap-2" aria-label="Atalhos de e-mail">
      {EMAIL_DOMAINS.map((domain) => <Button key={domain} type="button" variant="outline" className="h-12 text-base" onClick={() => onChange(textAnswer(applyEmailDomain(value, domain)))}>{domain}</Button>)}
    </div> : null}
  </div>;
}

/** Texto curto/longo, e-mail, placa/chassi/etiqueta (texto digitado), data, data e hora e hora. */
export function TextField(props: FieldProps) {
  const { item, answer, onChange, invalid, errorId } = props;
  const value = answer?.valueText ?? "";
  if (item.type === "email_address") return <EmailField {...props} />;
  if (item.type === "date_time") return <DateTimeField {...props} />;
  if (item.type === "date_only") {
    return <DateInput id={item.code} value={toDisplay("date_only", value)} invalid={invalid} describedBy={errorId}
      onText={(text) => onChange(textAnswer(fromInput("date_only", text)))} onIso={(iso) => onChange(textAnswer(iso))} />;
  }
  if (item.type === "time_only") {
    return <Input id={item.code} inputMode="numeric" autoComplete="off" placeholder="hh:mm" value={value} aria-invalid={invalid || undefined} aria-describedby={errorId}
      className="h-14 text-lg" onChange={(event) => onChange(textAnswer(fromInput("time_only", event.target.value)))} />;
  }
  if (item.type === "long_text") {
    return <div><Textarea id={item.code} value={value} invalid={invalid} describedBy={errorId} placeholder="Digite a resposta aqui" onChange={(text) => onChange(textAnswer(text))} />
      <MinHint min={item.config?.min_length} /></div>;
  }
  const plate = PLATE_TYPES.has(item.type);
  return <div>
    <Input id={item.code} value={value} autoComplete="off" autoCapitalize={plate ? "characters" : undefined} placeholder={PLACEHOLDERS[item.type] ?? "Digite a resposta aqui"}
      aria-invalid={invalid || undefined} aria-describedby={errorId} className={`h-14 text-lg ${plate ? "font-mono uppercase" : ""}`}
      onChange={(event) => onChange(textAnswer(item.type === "scan_code" || plate ? plateText(event.target.value) : event.target.value))} />
    <MinHint min={item.config?.min_length} />
  </div>;
}
