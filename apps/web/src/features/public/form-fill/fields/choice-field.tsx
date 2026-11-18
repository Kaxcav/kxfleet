import { useState } from "react";
import { Check, Search } from "lucide-react";
import { Input, Label } from "ui";
import { choiceAnswer, filterOptions, showsSearch, toggleMultiple, toggleSingle, twoButtonLayout } from "../choice-ui";
import { itemClass } from "../item-types";
import type { DraftAnswer, FormOption } from "../types";
import type { FieldProps } from "./field-types";
import { OptionButton } from "./option-button";
import { Textarea } from "./textarea";

interface ChoiceProps extends FieldProps {
  /** Escolha com auto-avanço (grava e avança sozinho depois de 100 ms). */
  onChoose(answer: DraftAnswer): void;
}

function Observation({ item, answer, onChange, invalid, errorId }: FieldProps) {
  if (answer?.answer !== "nok") return null;
  return <div className="mt-4">
    <Label htmlFor={`${item.code}-note`} className="text-base">Observação <span className="font-normal text-muted-foreground">(opcional)</span></Label>
    <Textarea id={`${item.code}-note`} className="mt-2" rows={3} value={answer.valueText ?? ""} invalid={invalid} describedBy={errorId}
      onChange={(value) => onChange({ ...answer, valueText: value })} />
  </div>;
}

/** Dois botões grandes lado a lado; a opção de atenção fica à esquerda, em cor de aviso (Sim/Não = `Não` | `Sim`). */
function TwoButtons({ item, answer, onChoose }: ChoiceProps) {
  const layout = twoButtonLayout(item);
  if (!layout) return null;
  const chosen = answer?.valueOptions ?? [];
  const pick = (option: FormOption) => onChoose(choiceAnswer(item, answer, toggleSingle([], option.code)));
  return <div role="radiogroup" aria-label={item.label} className="grid grid-cols-2 gap-3">
    <OptionButton tone={layout.leftIsWarning ? "warn" : "default"} selected={chosen.includes(layout.left.code)} onClick={() => pick(layout.left)}>{layout.left.label}</OptionButton>
    <OptionButton selected={chosen.includes(layout.right.code)} onClick={() => pick(layout.right)}>{layout.right.label}</OptionButton>
  </div>;
}

/** Lista com `Pesquisar` (tocar de novo na opção marcada desmarca). */
function ChoiceList({ item, answer, onChoose, onChange }: ChoiceProps) {
  const [query, setQuery] = useState("");
  const options = filterOptions(item.options ?? [], query);
  const chosen = answer?.valueOptions ?? [];
  const searchable = showsSearch(item);
  const pick = (option: FormOption) => {
    const next = toggleSingle(chosen, option.code);
    const built = choiceAnswer(item, answer, next);
    if (item.type === "dropdown") onChoose(built);
    else onChange(built);
  };
  return <div>
    {searchable ? <div className="relative mb-3">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input aria-label="Pesquisar" placeholder="Pesquisar" value={query} className="h-14 pl-10 text-base" onChange={(event) => setQuery(event.target.value)} />
    </div> : null}
    <div role="radiogroup" aria-label={item.label} className="max-h-[50vh] space-y-2 overflow-y-auto">
      {options.map((option) => <ChoiceRow key={option.code} option={option} selected={chosen.includes(option.code)} role="radio" onClick={() => pick(option)} />)}
      {options.length === 0 ? <p role="status" className="py-4 text-center text-base text-muted-foreground">Nenhuma opção encontrada.</p> : null}
    </div>
  </div>;
}

function ChoiceRow({ option, selected, role, onClick }: { option: FormOption; selected: boolean; role: "radio" | "checkbox"; onClick(): void }) {
  return <button type="button" role={role} aria-checked={selected} onClick={onClick}
    className={`flex min-h-14 w-full items-center gap-3 rounded-xl border-2 px-4 py-3 text-left text-lg transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60 ${selected ? "border-primary bg-primary/10 font-semibold" : "border-border bg-background hover:bg-accent"}`}>
    <span aria-hidden="true" className={`flex size-6 shrink-0 items-center justify-center border-2 ${role === "radio" ? "rounded-full" : "rounded-md"} ${selected ? "border-primary bg-primary text-primary-foreground" : "border-input"}`}>{selected ? <Check className="size-4" /> : null}</span>
    <span className="min-w-0 flex-1 break-words">{option.label}</span>
  </button>;
}

/** Múltipla escolha: caixas de seleção, sem auto-avanço. */
function MultiChoice({ item, answer, onChange }: ChoiceProps) {
  const options = item.options ?? [];
  const chosen = answer?.valueOptions ?? [];
  return <div role="group" aria-label={item.label} className="space-y-2">
    {options.map((option) => <ChoiceRow key={option.code} option={option} selected={chosen.includes(option.code)} role="checkbox"
      onClick={() => onChange(choiceAnswer(item, answer, toggleMultiple(options, chosen, option.code)))} />)}
  </div>;
}

/** Escolha única (2 opções = botões grandes), Lista e múltipla escolha; a observação aparece nas de atenção. */
export function ChoiceField(props: ChoiceProps) {
  const { item } = props;
  const body = itemClass(item) === "multiple_choice" ? <MultiChoice {...props} />
    : twoButtonLayout(item) ? <TwoButtons {...props} /> : <ChoiceList {...props} />;
  return <div>{body}<Observation {...props} /></div>;
}
