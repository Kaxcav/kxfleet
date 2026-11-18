import { Text, View } from "react-native";

import { tokens, useColors } from "../../../ui/theme";

/** Contorno de enquadramento + legenda sobre a câmera (`photo_guide`). */
export function GuideOverlay({ caption, aspect }: { caption: string; aspect: number }) {
  const colors = useColors();
  return (
    <View pointerEvents="none" style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" }}>
      <View
        testID="photo-guide-frame"
        style={{
          width: aspect >= 1 ? "84%" : `${Math.round(84 * aspect)}%`,
          aspectRatio: aspect,
          maxHeight: "84%",
          borderWidth: 3,
          borderStyle: "dashed",
          borderColor: colors.card,
          borderRadius: tokens.light.radius,
        }}
      />
      <View style={{ position: "absolute", top: tokens.spacing[2], paddingHorizontal: tokens.spacing[3], paddingVertical: tokens.spacing[1], borderRadius: tokens.light.radius, backgroundColor: colors.foreground, opacity: 0.8 }}>
        <Text style={{ color: colors.card, fontSize: tokens.typography.size14, fontWeight: tokens.typography.semibold }}>{caption}</Text>
      </View>
    </View>
  );
}
