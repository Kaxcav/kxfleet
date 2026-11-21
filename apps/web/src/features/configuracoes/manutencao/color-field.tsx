import { Input, Label } from "ui";
import { FALLBACK_COLOR, isHexColor } from "./setup-logic";

/** Cor em código hexadecimal (#RRGGBB) com a amostra ao lado. A cor errada fica marcada; o servidor também confere. */
export function ColorField({ id, value, onChange, disabled, label = "Código hexadecimal:", compact = false }: {
  id: string;
  value: string;
  onChange(value: string): void;
  disabled?: boolean;
  label?: string;
  compact?: boolean;
}) {
  const valid = isHexColor(value);
  return (
    <div className="flex items-center gap-2">
      <span
        aria-hidden="true"
        className="size-6 shrink-0 rounded-md border"
        style={{ backgroundColor: valid ? value.trim() : FALLBACK_COLOR }}
      />
      {compact ? <Label htmlFor={id} className="sr-only">{label}</Label> : <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>}
      <Input
        id={id}
        value={value}
        disabled={disabled}
        placeholder="#ffffff" /* color-literal-ok: exemplo de formato no campo */
        maxLength={7}
        aria-invalid={!valid}
        className="w-28 font-mono"
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
