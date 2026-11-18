import { Input, Label } from "ui";

interface AdvancedCodeProps {
  id: string;
  value: string;
  disabled: boolean;
  placeholder?: string;
  /** Linha menor (opções, apontamentos e campos de cabeçalho). */
  compact?: boolean;
  onChange(value: string): void;
  onFocus?(): void;
  onBlur?(): void;
}

/** "Nome interno" (código) escondido em "Opções avançadas": é gerado sozinho a partir do nome na tela. */
export function AdvancedCode({ id, value, disabled, placeholder, compact = false, onChange, onFocus, onBlur }: AdvancedCodeProps) {
  return <details className="mt-2 text-xs">
    <summary className="w-fit cursor-pointer select-none text-muted-foreground hover:text-foreground">Opções avançadas</summary>
    <div className="mt-2">
      <Label htmlFor={id} className={compact ? "text-xs" : undefined}>Nome interno</Label>
      <Input id={id} className={compact ? "mt-1 h-8 font-mono text-xs" : "mt-2 font-mono"} disabled={disabled} value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} onFocus={onFocus} onBlur={onBlur} />
      <p className="mt-1 text-muted-foreground">Não aparece para o motorista. É criado sozinho a partir do nome na tela; só mude se precisar de um nome fixo.</p>
    </div>
  </details>;
}
