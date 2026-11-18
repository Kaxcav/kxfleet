import type { KeyboardTypeOptions } from "react-native";

import { Button, Field } from "../../../ui/components";
import { baseAnswer, type ItemProps } from "./types";

const LABELS: Record<string, string> = {
  text: "Texto",
  long_text: "Texto",
  email_address: "E-mail",
  scan_code: "Código",
  plate_chassis: "Placa ou chassi",
  select_plate: "Placa",
};

/** text, long_text, email_address, scan_code, plate_chassis e select_plate (entrada digitada). */
export function TextItem({ item, sectionCode, answer, onChange, onOpenMedia }: ItemProps) {
  const multiline = item.type === "text" || item.type === "long_text";
  const upper = item.type === "plate_chassis";
  const keyboardType: KeyboardTypeOptions = item.type === "email_address" ? "email-address" : "default";
  return (
    <>
    {item.type === "scan_code" ? (
      <Button label="Ler etiqueta" testID={`scan-${sectionCode}-${item.code}`} variant="secondary" onPress={() => onOpenMedia("leitor")} />
    ) : null}
    <Field
      label={LABELS[item.type] ?? "Texto"}
      testID={`value-${sectionCode}-${item.code}`}
      value={answer?.valueText ?? ""}
      onChangeText={(value) => onChange(baseAnswer(sectionCode, item, { valueText: upper ? value.toUpperCase() : value }))}
      keyboardType={keyboardType}
      autoCapitalize={upper ? "characters" : item.type === "email_address" || item.type === "scan_code" ? "none" : "sentences"}
      multiline={multiline}
      maxLength={item.config?.max_length}
    />
    </>
  );
}
