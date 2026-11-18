/** Campos simples e acessíveis usados pelo editor e pelos filtros de robôs. */
import { useId, type ReactNode } from "react";
import { Button, Input, Label } from "ui";
import { appendToken, toggleIn } from "./robots-logic";

const selectClass =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";

export interface Option { value: string; label: string }

export function SelectField({ label, value, onChange, options, placeholder, disabled }: {
  label: string; value: string; onChange(value: string): void; options: Option[]; placeholder?: string; disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select id={id} className={selectClass} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

export function TextField({ label, value, onChange, placeholder, type = "text", disabled }: {
  label: string; value: string; onChange(value: string): void; placeholder?: string; type?: string; disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type={type} value={value} placeholder={placeholder} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function CheckGroup({ legend, options, selected, onChange, empty }: {
  legend: string; options: Option[]; selected: string[]; onChange(next: string[]): void; empty?: string;
}) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">{legend}</legend>
      {options.length === 0 ? <p className="text-xs text-muted-foreground">{empty ?? "Nenhuma opção disponível."}</p> : (
        <div className="flex max-h-44 flex-wrap gap-x-4 gap-y-1 overflow-y-auto rounded-md border p-2">
          {options.map((o) => (
            <label key={o.value} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4" checked={selected.includes(o.value)} onChange={() => onChange(toggleIn(selected, o.value))} />
              {o.label}
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

/** Texto (linha ou parágrafo) com os marcadores do catálogo ao lado, clicáveis para inserir. */
export function TokenTextField({ label, value, onChange, tokens, multiline }: {
  label: string; value: string; onChange(value: string): void; tokens: { token: string; label: string }[]; multiline?: boolean;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {multiline
        ? <textarea id={id} rows={3} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" value={value} onChange={(e) => onChange(e.target.value)} />
        : <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} />}
      {tokens.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Inserir dados em ${label}`}>
          <span className="text-xs text-muted-foreground">Inserir:</span>
          {tokens.map((t) => (
            <Button key={t.token} type="button" size="sm" variant="outline" className="h-6 px-2 text-xs" title={t.label}
              onClick={() => onChange(appendToken(value, t.token))}>
              {t.token}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return <div className="space-y-3 rounded-lg border p-4"><h4 className="text-sm font-semibold">{title}</h4>{children}</div>;
}
