import { View } from "react-native";

import { Button } from "../../../ui/components";
import { tokens } from "../../../ui/theme";
import { deriveAnswer } from "../answers";
import { AttentionExtras } from "./AttentionExtras";
import { baseAnswer, type ItemProps } from "./types";

const MAX_BUTTONS = 4;

/** single_choice, dropdown, os_category (sem bloco) e multiple_choice. */
export function ChoiceItem(props: ItemProps) {
  const { item, sectionCode, answer, onChange } = props;
  const multiple = item.type === "multiple_choice";
  const options = item.options ?? [];
  const chosen = answer?.valueOptions ?? [];

  const select = (code: string) => {
    const next = multiple
      ? chosen.includes(code) ? chosen.filter((candidate) => candidate !== code) : [...chosen, code]
      : [code];
    const draft = baseAnswer(sectionCode, item, { valueOptions: next });
    const derived = deriveAnswer(item, draft);
    // A observação só vale enquanto a resposta for de atenção.
    onChange({ ...draft, answer: derived, valueText: derived === "nok" ? answer?.valueText ?? "" : null });
  };

  const asRow = !multiple && options.length <= MAX_BUTTONS;
  return (
    <>
      <View style={{ flexDirection: asRow ? "row" : "column", flexWrap: asRow ? "wrap" : "nowrap", gap: tokens.spacing[2] }}>
        {options.map((option) => {
          const selected = chosen.includes(option.code);
          const mark = multiple ? (selected ? "☑ " : "☐ ") : selected ? "✓ " : "";
          return (
            <Button
              key={option.code}
              label={`${mark}${option.label}`}
              testID={`option-${sectionCode}-${item.code}-${option.code}`}
              variant={selected ? "primary" : "secondary"}
              style={asRow ? { flexGrow: 1, flexBasis: "45%" } : undefined}
              onPress={() => select(option.code)}
            />
          );
        })}
      </View>
      {answer && deriveAnswer(item, answer) === "nok" ? <AttentionExtras {...props} /> : null}
    </>
  );
}
