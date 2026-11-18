import { Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "ui";
import { END_JUMP } from "./types";
import type { JumpTarget } from "./types";

const SEQUENCE = "__sequence__";

interface JumpSelectProps {
  id: string;
  label: string;
  value: string | undefined;
  /** Somente itens posteriores ao item de origem. */
  targets: JumpTarget[];
  disabled: boolean;
  compact?: boolean;
  onChange(value: string | undefined): void;
}

/** Seletor de "Ir para": seguir a ordem, itens posteriores ou encerrar. Nunca texto livre. */
export function JumpSelect({ id, label, value, targets, disabled, compact, onChange }: JumpSelectProps) {
  const known = !value || value === END_JUMP || targets.some((target) => target.code === value);
  return <div>
    <Label htmlFor={id} className={compact ? "text-xs" : undefined}>{label}</Label>
    <Select value={value || SEQUENCE} disabled={disabled} onValueChange={(next) => onChange(next === SEQUENCE ? undefined : next)}>
      <SelectTrigger id={id} className={compact ? "mt-1 h-8 text-xs" : "mt-2"}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={SEQUENCE}>Seguir a ordem</SelectItem>
        {targets.map((target) => <SelectItem key={target.code} value={target.code}>{target.label} ({target.code})</SelectItem>)}
        <SelectItem value={END_JUMP}>Encerrar o checklist</SelectItem>
        {!known && value ? <SelectItem value={value}>{value} (destino inválido)</SelectItem> : null}
      </SelectContent>
    </Select>
  </div>;
}
