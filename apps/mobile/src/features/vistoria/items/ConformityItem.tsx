import { View } from "react-native";

import type { Answer } from "../../../types";
import { Button, type IconName } from "../../../ui/components";
import { CONFORMIDADE } from "../../../ui/textos";
import { tokens } from "../../../ui/theme";
import { AttentionExtras } from "./AttentionExtras";
import { baseAnswer, type ItemProps } from "./types";

/** Ícone de cada resposta: cheio quando escolhida, só contorno quando não. */
const ICONES: Record<Answer, { on: IconName; off: IconName }> = {
  ok: { on: "checkmark-circle", off: "checkmark-circle-outline" },
  nok: { on: "close-circle", off: "close-circle-outline" },
  na: { on: "remove-circle", off: "remove-circle-outline" },
};

/** OK / Não OK / N/A como botões largos lado a lado; "Não OK" abre na hora a observação e a foto. */
export function ConformityItem(props: ItemProps) {
  const { item, sectionCode, answer, onChange } = props;
  const options: Answer[] = ["ok", "nok", ...(item.type === "ok_nok_na" ? ["na" as const] : [])];
  const respond = (value: Answer) => {
    onChange(baseAnswer(sectionCode, item, {
      answer: value,
      valueText: value === "nok" ? answer?.valueText ?? "" : null,
    }));
  };
  return (
    <>
      <View accessibilityRole="radiogroup" style={{ flexDirection: "row", gap: tokens.spacing[2] }}>
        {options.map((option) => {
          const selected = answer?.answer === option;
          return (
            <Button
              key={option}
              // O " ✓" no texto é parte do contrato dos testes no celular (Maestro procura "OK" exato até todos serem respondidos).
              label={`${CONFORMIDADE[option]}${selected ? " ✓" : ""}`}
              testID={`answer-${sectionCode}-${item.code}-${option}`}
              variant={selected ? (option === "nok" ? "danger" : "primary") : "secondary"}
              icon={selected ? ICONES[option].on : ICONES[option].off}
              large
              style={{ flex: 1, paddingHorizontal: tokens.spacing[2], minHeight: 64 }}
              onPress={() => respond(option)}
            />
          );
        })}
      </View>
      {answer?.answer === "nok" ? <AttentionExtras {...props} /> : null}
    </>
  );
}
