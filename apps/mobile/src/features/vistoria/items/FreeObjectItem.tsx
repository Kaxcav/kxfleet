import { Field } from "../../../ui/components";
import { readFreeText } from "../answers";
import { baseAnswer, type ItemProps } from "./types";

/** part_items e change_operation: entrada livre gravada em value_json {"text": "..."}. */
export function FreeObjectItem({ item, sectionCode, answer, onChange }: ItemProps) {
  return (
    <Field
      label={item.type === "part_items" ? "Peças" : "Operação"}
      testID={`value-${sectionCode}-${item.code}`}
      value={readFreeText(answer)}
      onChangeText={(text) => onChange(baseAnswer(sectionCode, item, { valueJson: { text } }))}
      autoCapitalize="sentences"
      multiline
      maxLength={2000}
    />
  );
}
