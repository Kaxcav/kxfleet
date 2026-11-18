import { Field } from "../../../ui/components";
import { parseDecimalInput } from "../number";
import { baseAnswer, type ItemProps } from "./types";

const LABELS: Record<string, string> = {
  number: "Valor numérico",
  decimal: "Valor decimal",
  currency: "Valor em reais",
  hour_meter: "Horas do horímetro",
};

/** number, decimal, currency e hour_meter (rating tem componente próprio). */
export function NumericItem({ item, sectionCode, answer, onChange, question }: ItemProps) {
  const change = (input: string) => {
    const parsed = parseDecimalInput(input);
    onChange(baseAnswer(sectionCode, item, { valueNumber: parsed.value, numberInput: input, numberInvalid: !parsed.valid }));
  };
  return (
    <Field
      label={LABELS[item.type] ?? "Valor numérico"}
      testID={`value-${sectionCode}-${item.code}`}
      value={answer?.numberInput ?? answer?.valueNumber?.toString() ?? ""}
      onChangeText={change}
      placeholder={question && item.type === "currency" ? "R$ 0,00" : undefined}
      keyboardType="decimal-pad"
      prefix={item.type === "currency" ? "R$" : undefined}
      suffix={item.type === "hour_meter" ? "h" : undefined}
    />
  );
}
