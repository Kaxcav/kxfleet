import { currentDateTime, currentTime, fromInput, todayDate, toDisplay } from "../datetime";
import { Button, Field } from "../../../ui/components";
import { baseAnswer, type ItemProps } from "./types";

const PLACEHOLDERS: Record<string, string> = {
  date_only: "DD/MM/AAAA",
  date_time: "DD/MM/AAAA HH:MM",
  time_only: "HH:MM",
};

// Máscaras exibidas pela plataforma anterior (fluxo "uma questão por tela").
const QUESTION_PLACEHOLDERS: Record<string, string> = {
  date_only: "dd/MM/aaaa",
  date_time: "dd/MM/aaaa HH:mm",
};

/** date_only, date_time e time_only com entrada mascarada e botão Hoje/Agora. */
export function DateTimeItem({ item, sectionCode, answer, onChange, question }: ItemProps) {
  const type = item.type;
  const set = (valueText: string) => onChange(baseAnswer(sectionCode, item, { valueText }));
  const now = () => {
    const date = new Date();
    set(type === "date_only" ? todayDate(date) : type === "date_time" ? currentDateTime(date) : currentTime(date));
  };
  return (
    <>
      <Field
        label={type === "date_only" ? "Data" : type === "date_time" ? "Data e hora" : "Hora"}
        testID={`value-${sectionCode}-${item.code}`}
        value={toDisplay(type, answer?.valueText ?? "")}
        onChangeText={(input) => set(fromInput(type, input))}
        placeholder={question ? QUESTION_PLACEHOLDERS[type] ?? PLACEHOLDERS[type] : PLACEHOLDERS[type]}
        keyboardType="number-pad"
      />
      <Button
        label={type === "date_only" ? "Hoje" : "Agora"}
        testID={`now-${sectionCode}-${item.code}`}
        variant="secondary"
        onPress={now}
      />
    </>
  );
}
