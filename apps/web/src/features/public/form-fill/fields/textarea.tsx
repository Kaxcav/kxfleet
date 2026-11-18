interface Props {
  id: string;
  value: string;
  onChange(value: string): void;
  rows?: number;
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
  className?: string;
}

/** Campo de texto de várias linhas (o pacote de componentes não tem um). */
export function Textarea({ id, value, onChange, rows = 6, placeholder, invalid, describedBy, className = "" }: Props) {
  return <textarea
    id={id} value={value} rows={rows} placeholder={placeholder} aria-invalid={invalid || undefined} aria-describedby={describedBy}
    className={`block w-full rounded-lg border border-input bg-background px-3 py-3 text-base shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive ${className}`}
    onChange={(event) => onChange(event.target.value)}
  />;
}
