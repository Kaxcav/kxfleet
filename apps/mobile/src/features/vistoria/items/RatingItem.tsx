import { Pressable, Text, View } from "react-native";

import { tokens, useColors } from "../../../ui/theme";
import { baseAnswer, type ItemProps } from "./types";

const GLYPHS: Record<string, readonly string[]> = {
  stars: ["★", "★", "★", "★", "★"],
  heart: ["♥", "♥", "♥", "♥", "♥"],
  thumbs_up: ["▲", "▲", "▲", "▲", "▲"],
  numeric_scale: ["1", "2", "3", "4", "5"],
  emoji: ["✖", "▼", "●", "▲", "✔"],
};
const CUMULATIVE = new Set(["stars", "heart", "thumbs_up"]);

export function RatingItem({ item, sectionCode, answer, onChange }: ItemProps) {
  const colors = useColors();
  const requested = item.config?.rating_format;
  const format = requested && GLYPHS[requested] ? requested : "stars";
  const glyphs = GLYPHS[format] ?? [];
  const current = answer?.valueNumber ?? 0;
  const left = item.config?.rating_left_label;
  const right = item.config?.rating_right_label;
  return (
    <View style={{ gap: tokens.spacing[2] }}>
      <View style={{ flexDirection: "row", gap: tokens.spacing[2] }}>
        {glyphs.map((glyph, index) => {
          const value = index + 1;
          const active = CUMULATIVE.has(format) ? value <= current : value === current;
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
                borderColor: colors.border,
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
