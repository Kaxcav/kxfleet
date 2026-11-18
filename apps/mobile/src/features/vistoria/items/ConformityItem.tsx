import { View } from "react-native";

import type { Answer } from "../../../types";
import { Button } from "../../../ui/components";
import { CONFORMIDADE } from "../../../ui/textos";
import { tokens } from "../../../ui/theme";
import { AttentionExtras } from "./AttentionExtras";
import { baseAnswer, type ItemProps } from "./types";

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
      <View style={{ flexDirection: "row", gap: tokens.spacing[2] }}>
        {options.map((option) => {
          const label = CONFORMIDADE[option];
          const selected = answer?.answer === option;
          return (
            <Button
              key={option}
              label={`${label}${selected ? " ✓" : ""}`}
              testID={`answer-${sectionCode}-${item.code}-${option}`}
              variant={selected ? "primary" : "secondary"}
              style={{ flex: 1, paddingHorizontal: tokens.spacing[2] }}
              onPress={() => respond(option)}
            />
          );
        })}
      </View>
      {answer?.answer === "nok" ? <AttentionExtras {...props} /> : null}
    </>
  );
}
