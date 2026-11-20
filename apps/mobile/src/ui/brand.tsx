import type { StyleProp, ViewStyle } from "react-native";
import { View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";

import { useColors } from "./theme";

export interface BrandMarkProps {
  /** Tamanho do quadrado do símbolo em dp (padrão: 40). */
  size?: number;
  /** Cor de fundo do símbolo (padrão: `colors.primary`). */
  color?: string;
  /** Cor do traço interno (padrão: `colors.primaryForeground`). */
  foregroundColor?: string;
  /** Rótulo para leitor de tela (padrão: `"HyperFleet"`). */
  label?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/** Símbolo vetorial do HyperFleet (`apps/web/public/kxfleet-icon.svg`) adaptado às cores do tema/empresa. */
export function BrandMark({
  size = 40,
  color,
  foregroundColor,
  label = "HyperFleet",
  testID = "brand-mark",
  style,
}: BrandMarkProps) {
  const colors = useColors();
  const fill = color ?? colors.primary;
  const stroke = foregroundColor ?? colors.primaryForeground;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      testID={testID}
      style={[{ width: size, height: size }, style]}
    >
      <Svg width={size} height={size} viewBox="0 0 512 512">
        <Rect width={512} height={512} rx={112} fill={fill} />
        <Path
          d="M132 112v288M132 268l128-156M132 268l140 132"
          fill="none"
          stroke={stroke}
          strokeWidth={48}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Path
          d="M292 172l88 88m0-88-88 88"
          fill="none"
          stroke={stroke}
          strokeWidth={40}
          strokeLinecap="round"
        />
      </Svg>
    </View>
  );
}
