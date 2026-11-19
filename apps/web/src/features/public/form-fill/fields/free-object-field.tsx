import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Button, Input, Label } from "ui";
import {
  MIN_PART_QUANTITY, formatQuantity, parseQuantity, readOperation, readPartRows, sanitizeQuantityInput, stepQuantity, type PartRow,
} from "../free-object";
import type { DraftAnswer } from "../types";
import type { FieldProps } from "./field-types";
import { Textarea } from "./textarea";

function partsAnswer(rows: PartRow[]): DraftAnswer {
  return { answer: "ok", valueNumber: null, valueText: null, valueJson: { items: rows } };
}

/** Quantidade com + e - (mínimo 1); guarda o texto digitado ("1,") sem atropelar a vírgula. */
function QuantityInput({ label, value, onChange }: { label: string; value: number; onChange(value: number): void }) {
  // Enquanto digita, mostra o texto como foi digitado ("1,"); ao sair, volta a mostrar o número formatado.
  const [typing, setTyping] = useState<string>();
  const shown = typing ?? formatQuantity(value);
  const atMin = value <= MIN_PART_QUANTITY;
  const apply = (next: number) => { setTyping(undefined); onChange(next); };
  return <>
    <Button
      type="button"
      variant="outline"
      className="h-12 w-12"
      aria-label="Diminuir a quantidade"
      disabled={atMin}
      title={atMin ? "A quantidade mínima é 1. Use Remover para tirar o item." : undefined}
      onClick={() => apply(stepQuantity(value, -1))}
    ><Minus aria-hidden="true" /></Button>
    <Input aria-label={label} inputMode="decimal" value={shown} className="h-12 w-24 text-center text-lg"
      onChange={(event) => { const clean = sanitizeQuantityInput(event.target.value); setTyping(clean); onChange(parseQuantity(clean)); }}
      onBlur={() => setTyping(undefined)} />
    <Button type="button" variant="outline" className="h-12 w-12" aria-label="Aumentar a quantidade" onClick={() => apply(stepQuantity(value, 1))}><Plus aria-hidden="true" /></Button>
  </>;
}

/** Itens/peças em linhas: descrição e quantidade (com + e -). */
function PartItems({ item, answer, onChange }: FieldProps) {
  const rows = readPartRows(answer);
  const set = (index: number, patch: Partial<PartRow>) => onChange(partsAnswer(rows.map((row, i) => (i === index ? { ...row, ...patch } : row))));
  return <div className="space-y-3">
    <ul className="space-y-3">
      {rows.map((row, index) => <li key={index} className="rounded-xl border p-3">
        <Label htmlFor={`${item.code}-d${index}`} className="text-base">Item {index + 1}</Label>
        <Input id={`${item.code}-d${index}`} value={row.description} placeholder="Digitar..." className="mt-2 h-14 text-base" onChange={(event) => set(index, { description: event.target.value })} />
        <div className="mt-3 flex items-center gap-2">
          <span className="text-base">Quantidade</span>
          <QuantityInput label={`Quantidade do item ${index + 1}`} value={row.quantity} onChange={(quantity) => set(index, { quantity })} />
          <Button type="button" variant="ghost" className="ml-auto h-12" onClick={() => onChange(partsAnswer(rows.filter((_, i) => i !== index)))}>Remover</Button>
        </div>
      </li>)}
    </ul>
    <Button type="button" variant="outline" className="h-14 w-full text-base" onClick={() => onChange(partsAnswer([...rows, { description: "", quantity: 1 }]))}><Plus aria-hidden="true" />Adicionar item</Button>
  </div>;
}

/** Mudar operação: registra no checklist a nova operação do veículo e o formulário indicado para ela. */
function ChangeOperation({ item, answer, onChange, invalid, errorId }: FieldProps) {
  const value = readOperation(answer);
  const opHelpId = `${item.code}-op-help`;
  const ckHelpId = `${item.code}-ck-help`;
  const opDescribedBy = [opHelpId, errorId].filter(Boolean).join(" ");
  const ckDescribedBy = [ckHelpId, errorId].filter(Boolean).join(" ");
  const set = (patch: Partial<typeof value>) => onChange({ answer: "ok", valueNumber: null, valueText: null, valueJson: { ...value, ...patch } });
  return <div className="space-y-4">
    <p className="text-sm leading-relaxed text-muted-foreground">
      Informe para qual operação o veículo vai seguir. Essa anotação fica registrada neste checklist para a equipe acompanhar.
    </p>
    <div>
      <Label htmlFor={`${item.code}-op`} className="text-base">Nova operação do veículo</Label>
      <p id={opHelpId} className="mt-1 text-sm text-muted-foreground">Para qual atividade, rota ou contrato o veículo passa a rodar.</p>
      <Input
        id={`${item.code}-op`}
        value={value.operation}
        aria-invalid={invalid || undefined}
        aria-describedby={opDescribedBy}
        className="mt-2 h-14 text-base"
        placeholder="Ex.: Transferência entre filiais"
        onChange={(event) => set({ operation: event.target.value })}
      />
    </div>
    <div>
      <Label htmlFor={`${item.code}-ck`} className="text-base">Checklist que passa a valer</Label>
      <p id={ckHelpId} className="mt-1 text-sm text-muted-foreground">Qual formulário de vistoria deve ser usado nessa operação ou observações sobre a troca.</p>
      <Textarea
        id={`${item.code}-ck`}
        className="mt-2"
        rows={3}
        value={value.checklist}
        invalid={invalid}
        describedBy={ckDescribedBy}
        placeholder="Ex.: Pré-viagem rodoviário"
        onChange={(text) => set({ checklist: text })}
      />
    </div>
  </div>;
}

export function FreeObjectField(props: FieldProps) {
  return props.item.type === "part_items" ? <PartItems {...props} /> : <ChangeOperation {...props} />;
}
