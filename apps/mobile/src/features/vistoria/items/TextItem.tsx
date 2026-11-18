import { View, type KeyboardTypeOptions } from "react-native";

import { useAppStore } from "../../../store/app";
import { Button, Field, Message } from "../../../ui/components";
import { codeScanButtonVisible } from "../../access/appAccess";
import { tokens } from "../../../ui/theme";
import { baseAnswer, type ItemProps } from "./types";

// Textos da plataforma anterior (só no fluxo "uma questão por tela").
const TEXT_PLACEHOLDER = "Digite a resposta aqui";
const EMAIL_PLACEHOLDER = "nome@email.com";
const EMAIL_DOMAINS = ["@gmail.com", "@hotmail.com", "@outlook.com.br", "@outlook.com"] as const;

const LABELS: Record<string, string> = {
  text: "Texto",
  long_text: "Texto",
  email_address: "E-mail",
  scan_code: "Código",
  plate_chassis: "Placa ou chassi",
  select_plate: "Placa",
};

/** text, long_text, email_address, scan_code, plate_chassis e select_plate (entrada digitada). */
export function TextItem({ item, sectionCode, answer, onChange, onOpenMedia, question }: ItemProps) {
  const access = useAppStore((state) => state.access);
  // Resposta curta (`text`) é de uma linha no fluxo por questão (plataforma anterior); texto longo é multilinha sempre.
  const multiline = item.type === "long_text" || (item.type === "text" && !question);
  const upper = item.type === "plate_chassis";
  const keyboardType: KeyboardTypeOptions = item.type === "email_address" ? "email-address" : "default";
  const value = answer?.valueText ?? "";
  const set = (text: string) => onChange(baseAnswer(sectionCode, item, { valueText: upper ? text.toUpperCase() : text }));
  const minLength = item.config?.min_length;
  const showChips = question && item.type === "email_address" && value.trim() !== "" && !value.includes("@");
  return (
    <>
    {codeScanButtonVisible(item, access) ? (
      <Button label="Ler etiqueta" testID={`scan-${sectionCode}-${item.code}`} variant="secondary" onPress={() => onOpenMedia("leitor")} />
    ) : null}
    <Field
      label={LABELS[item.type] ?? "Texto"}
      testID={`value-${sectionCode}-${item.code}`}
      value={value}
      onChangeText={set}
      placeholder={question ? (item.type === "email_address" ? EMAIL_PLACEHOLDER : TEXT_PLACEHOLDER) : undefined}
      keyboardType={keyboardType}
      autoCapitalize={upper ? "characters" : item.type === "email_address" || item.type === "scan_code" ? "none" : "sentences"}
      multiline={multiline}
      maxLength={item.config?.max_length}
    />
    {question && minLength !== undefined ? <Message text={`Mínimo ${minLength} caracteres`} /> : null}
    {showChips ? (
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: tokens.spacing[2] }}>
        {EMAIL_DOMAINS.map((domain) => (
          <Button key={domain} label={domain} testID={`email-domain-${sectionCode}-${item.code}-${domain}`} variant="secondary" onPress={() => set(`${value.trim()}${domain}`)} />
        ))}
      </View>
    ) : null}
    </>
  );
}
