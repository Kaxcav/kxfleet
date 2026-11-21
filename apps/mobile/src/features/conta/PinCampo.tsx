import { useRef } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

import { Icon } from "../../ui/icons";
import { tokens, useColors } from "../../ui/theme";
import { pinDots, sanitizePin } from "./telas";

export interface PinCampoProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  testID: string;
  /** Frase curta sob o campo (o que falta ou o erro). */
  note?: string;
  error?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
}

/** Campo de PIN: teclado numérico do sistema e os dígitos aparecem como pontos (nunca o número). */
export function PinCampo({ label, value, onChange, testID, note, error = false, disabled = false, autoFocus = false }: PinCampoProps) {
  const colors = useColors();
  const input = useRef<TextInput>(null);
  const dots = pinDots(value.length);
  return (
    <View style={{ gap: tokens.spacing[2] }}>
      <Text style={{ color: colors.foreground, fontSize: tokens.typography.size16, fontWeight: tokens.typography.semibold }}>{label}</Text>
      <Pressable
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        onPress={() => input.current?.focus()}
        style={{
          minHeight: 64,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: tokens.spacing[3],
          borderWidth: 1,
          borderColor: error ? colors.destructive : colors.input,
          borderRadius: colors.radius,
          backgroundColor: colors.card,
        }}
      >
        {dots.map((filled, index) => (
          <View
            key={index}
            style={{
              width: 16,
              height: 16,
              borderRadius: 8,
              borderWidth: 2,
              borderColor: filled ? colors.foreground : colors.mutedForeground,
              backgroundColor: filled ? colors.foreground : undefined,
            }}
          />
        ))}
        <TextInput
          ref={input}
          testID={testID}
          accessible
          accessibilityLabel={`${label}, ${value.length} ${value.length === 1 ? "número digitado" : "números digitados"}`}
          value={value}
          onChangeText={(text) => onChange(sanitizePin(text))}
          keyboardType="number-pad"
          secureTextEntry
          maxLength={6}
          editable={!disabled}
          autoFocus={autoFocus}
          caretHidden
          contextMenuHidden
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, opacity: 0.02, color: colors.foreground }}
        />
      </Pressable>
      {note ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: tokens.spacing[2] }}>
          <Icon name={error ? "alert-circle-outline" : "information-circle-outline"} size={16} color={error ? colors.destructive : colors.mutedForeground} />
          <Text style={{ flex: 1, fontSize: tokens.typography.size14, color: error ? colors.destructive : colors.mutedForeground }}>{note}</Text>
        </View>
      ) : null}
    </View>
  );
}
