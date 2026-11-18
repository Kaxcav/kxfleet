import { Pressable, Text, View } from "react-native";

import { tokens, useColors } from "../../../ui/theme";
import { ratingActive, ratingFormat, ratingGlyphs } from "../ratingUi";
import { baseAnswer, type ItemProps } from "./types";

/** Avaliação: 5 botões no formato de config.rating_format, com os textos das pontas abaixo. */
export function RatingItem({ item, sectionCode, answer, onChange }: ItemProps) {
  const colors = useColors();
  const format = ratingFormat(item.config?.rating_format);
  const glyphs = ratingGlyphs(format);
  const current = answer?.valueNumber ?? 0;
  const left = item.config?.rating_left_label;
  const right = item.config?.rating_right_label;
  return (
    <View style={{ gap: tokens.spacing[2] }}>
      <View style={{ flexDirection: "row", gap: tokens.spacing[2] }}>
        {glyphs.map((glyph, index) => {
          const value = index + 1;
          const active = ratingActive(format, value, current);
          return (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityLabel={`Nota ${value} de 5`}
              accessibilityState={{ selected: value === current }}
              testID={`rating-${sectionCode}-${item.code}-${value}`}
              onPress={() => onChange(baseAnswer(sectionCode, item, { valueNumber: value }))}
              style={{
                flex: 1,
                minHeight: 48,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: tokens.light.radius,
                borderWidth: 1,
                borderColor: value === current ? colors.primary : colors.border,
                backgroundColor: active ? colors.primary : colors.secondary,
              }}
            >
              <Text style={{ fontSize: tokens.typography.size18, color: active ? colors.primaryForeground : colors.secondaryForeground }}>{glyph}</Text>
            </Pressable>
          );
        })}
      </View>
      {left || right ? (
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={{ color: colors.mutedForeground, fontSize: tokens.typography.size12 }}>{left ?? ""}</Text>
          <Text style={{ color: colors.mutedForeground, fontSize: tokens.typography.size12 }}>{right ?? ""}</Text>
        </View>
      ) : null}
    </View>
  );
}
