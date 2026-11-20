import { Ionicons } from "@expo/vector-icons";
import type { ColorValue, StyleProp, TextStyle } from "react-native";

import { useColors } from "./theme";

export type IconName = keyof typeof Ionicons.glyphMap;

export interface IconProps {
  name: IconName;
  size?: number;
  color?: ColorValue;
  /** Rótulo para leitor de tela; omitido quando o ícone acompanha texto visível ao lado. */
  label?: string;
  accessibilityLabel?: string;
  style?: StyleProp<TextStyle>;
  testID?: string;
}

/** Ícone da família Ionicons com tratamento explícito de acessibilidade (decorativo vs. rotulado). */
export function Icon({
  name,
  size = 20,
  color,
  label,
  accessibilityLabel,
  style,
  testID,
}: IconProps) {
  const colors = useColors();
  const resolvedLabel = (accessibilityLabel ?? label)?.trim();
  if (resolvedLabel) {
    return (
      <Ionicons
        name={name}
        size={size}
        color={color ?? colors.foreground}
        accessibilityRole="image"
        accessibilityLabel={resolvedLabel}
        style={style}
        testID={testID}
      />
    );
  }
  return (
    <Ionicons
      name={name}
      size={size}
      color={color ?? colors.foreground}
      accessible={false}
      importantForAccessibility="no"
      style={style}
      testID={testID}
    />
  );
}
