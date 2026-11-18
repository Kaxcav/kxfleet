import { Check, Minus, X } from "lucide-react";
import { Label, } from "ui";
import { OptionButton } from "./option-button";
import type { FieldProps } from "./field-types";
import { Textarea } from "./textarea";
import type { AnswerCode } from "../types";

/** OK / Não OK / N/A. Em "Não OK" pede a descrição do problema. */
export function ConformityField({ item, answer, onChange, invalid, errorId }: FieldProps) {
  const choose = (value: AnswerCode) => onChange({ answer: value, valueNumber: null, valueText: value === "nok" ? answer?.valueText ?? "" : null });
  const withNa = item.type === "ok_nok_na";
  return <div>
    <div role="radiogroup" aria-label={item.label} className="grid gap-3 sm:grid-cols-3">
      <OptionButton selected={answer?.answer === "nok"} tone="warn" onClick={() => choose("nok")}><X className="size-6" aria-hidden="true" />Não OK</OptionButton>
      <OptionButton selected={answer?.answer === "ok"} onClick={() => choose("ok")}><Check className="size-6" aria-hidden="true" />OK</OptionButton>
      {withNa ? <OptionButton selected={answer?.answer === "na"} onClick={() => choose("na")}><Minus className="size-6" aria-hidden="true" />N/A</OptionButton> : null}
    </div>
    {answer?.answer === "nok" ? <div className="mt-4">
      <Label htmlFor={`${item.code}-note`} className="text-base">Descreva o problema</Label>
      <Textarea id={`${item.code}-note`} className="mt-2" rows={4} value={answer.valueText ?? ""} invalid={invalid} describedBy={errorId}
        onChange={(value) => onChange({ ...answer, valueText: value })} placeholder="Digite a resposta aqui" />
    </div> : null}
  </div>;
}
