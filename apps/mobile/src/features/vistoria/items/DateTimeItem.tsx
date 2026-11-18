import { useState } from "react";

import { composeDateTime, currentDateTime, currentTime, fromInput, maskDate, splitDateTime, todayDate, toDisplay, validIsoDate, validRfc3339 } from "../datetime";
import { Button, Field } from "../../../ui/components";
import { CalendarPicker } from "./CalendarPicker";
import { baseAnswer, type ItemProps } from "./types";

const PLACEHOLDERS: Record<string, string> = {
  date_only: "dd/mm/aaaa",
  date_time: "dd/mm/aaaa hh:mm",
  time_only: "hh:mm",
};

// Máscaras exibidas pela plataforma anterior (fluxo "uma questão por tela").
const QUESTION_PLACEHOLDERS: Record<string, string> = {
  date_only: "dd/MM/aaaa",
  date_time: "dd/MM/aaaa",
};

/** YYYY-MM-DD -> dd/MM/aaaa. */
function isoToDisplay(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/**
 * date_only, date_time e time_only com entrada mascarada e botão Hoje/Agora. Data e data/hora têm o calendário
 * (aberto pelo botão ao lado do campo) tanto no fluxo por seções quanto por questão; só no fluxo por questão a
 * data/hora ganha um campo de hora `00:00` à parte. O valor gravado é o mesmo nos dois.
 */
export function DateTimeItem({ item, sectionCode, answer, onChange, question }: ItemProps) {
  const type = item.type;
  const [open, setOpen] = useState(false);
  const set = (valueText: string) => onChange(baseAnswer(sectionCode, item, { valueText }));
  const now = () => {
    const date = new Date();
    set(type === "date_only" ? todayDate(date) : type === "date_time" ? currentDateTime(date) : currentTime(date));
  };
  const value = answer?.valueText ?? "";
  const withCalendar = type === "date_only" || type === "date_time";
  const split = type === "date_time" ? splitDateTime(value) : undefined;
  const selectedIso = type === "date_only" ? (validIsoDate(value) ? value : undefined) : validRfc3339(value) ? value.slice(0, 10) : undefined;
  const pick = (iso: string) => {
    set(type === "date_only" ? iso : composeDateTime(isoToDisplay(iso), split?.time ?? ""));
    setOpen(false);
  };

  // Data e hora no fluxo por questão: campo de data + campo de hora.
  if (question === true && withCalendar && type === "date_time" && split) {
    return (
      <>
        <Field
          label="Data"
          testID={`value-${sectionCode}-${item.code}`}
          value={split.date}
          onChangeText={(input) => set(composeDateTime(maskDate(input), split.time))}
          placeholder={QUESTION_PLACEHOLDERS.date_time}
          keyboardType="number-pad"
        />
        <Button label={open ? "Fechar calendário" : "Calendário"} testID={`calendar-${sectionCode}-${item.code}`} variant="secondary" onPress={() => setOpen((current) => !current)} />
        {open ? <CalendarPicker testID={`calendar-panel-${sectionCode}-${item.code}`} selectedIso={selectedIso} config={item.config} onSelect={pick} /> : null}
        <Field
          label="Hora"
          testID={`time-${sectionCode}-${item.code}`}
          value={split.time}
          onChangeText={(input) => set(composeDateTime(split.date, input))}
          placeholder="00:00"
          keyboardType="number-pad"
        />
        <Button label="Agora" testID={`now-${sectionCode}-${item.code}`} variant="secondary" onPress={now} />
      </>
    );
  }

  return (
    <>
      <Field
        label={type === "date_only" ? "Data" : type === "date_time" ? "Data e hora" : "Hora"}
        testID={`value-${sectionCode}-${item.code}`}
        value={toDisplay(type, value)}
        onChangeText={(input) => set(fromInput(type, input))}
        placeholder={question ? QUESTION_PLACEHOLDERS[type] ?? PLACEHOLDERS[type] : PLACEHOLDERS[type]}
        keyboardType="number-pad"
      />
      {withCalendar ? (
        <>
          <Button label={open ? "Fechar calendário" : "Calendário"} testID={`calendar-${sectionCode}-${item.code}`} variant="secondary" onPress={() => setOpen((current) => !current)} />
          {open ? <CalendarPicker testID={`calendar-panel-${sectionCode}-${item.code}`} selectedIso={selectedIso} config={item.config} onSelect={pick} /> : null}
        </>
      ) : null}
      <Button
        label={type === "date_only" ? "Hoje" : "Agora"}
        testID={`now-${sectionCode}-${item.code}`}
        variant="secondary"
        onPress={now}
      />
    </>
  );
}
