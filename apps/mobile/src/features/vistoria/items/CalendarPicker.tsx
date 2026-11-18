import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { tokens, useColors } from "../../../ui/theme";
import { initialMonth, isDayEnabled, monthGrid, monthTitle, shiftMonth, WEEKDAY_INITIALS } from "../calendar";
import { todayDate } from "../datetime";

/** Calendário próprio (React Native puro): mês/ano com setas, iniciais S T Q Q S S D, hoje destacado, dias fora da janela desabilitados. */
export function CalendarPicker({ selectedIso, config, onSelect, testID }: {
  selectedIso: string | undefined;
  config: { block_past_date?: boolean; limit_days?: number } | undefined;
  onSelect: (iso: string) => void;
  testID: string;
}) {
  const colors = useColors();
  const now = new Date();
  const today = todayDate(now);
  const [view, setView] = useState(() => initialMonth(selectedIso, now));
  const weeks = monthGrid(view.year, view.month);
  const move = (delta: number) => setView((current) => shiftMonth(current.year, current.month, delta));
  const arrow = (label: string, glyph: string, delta: number) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={`${testID}-${delta < 0 ? "prev" : "next"}`}
      onPress={() => move(delta)}
      style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
    >
      <Text style={{ color: colors.foreground, fontSize: tokens.typography.size24 }}>{glyph}</Text>
    </Pressable>
  );
  return (
    <View testID={testID} style={{ gap: tokens.spacing[2], padding: tokens.spacing[2], borderWidth: 1, borderColor: colors.border, borderRadius: tokens.light.radius, backgroundColor: colors.card }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        {arrow("Mês anterior", "‹", -1)}
        <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: tokens.typography.size16, fontWeight: tokens.typography.semibold }}>{monthTitle(view.year, view.month)}</Text>
        {arrow("Próximo mês", "›", 1)}
      </View>
      <View style={{ flexDirection: "row" }}>
        {WEEKDAY_INITIALS.map((initial, index) => (
          <Text key={index} style={{ flex: 1, textAlign: "center", color: colors.mutedForeground, fontSize: tokens.typography.size12 }}>{initial}</Text>
        ))}
      </View>
      {weeks.map((week) => (
        <View key={week[0]?.iso} style={{ flexDirection: "row" }}>
          {week.map((cell) => {
            if (!cell.inMonth) return <View key={cell.iso} style={{ flex: 1, height: 40 }} />;
            const enabled = isDayEnabled(cell.iso, config, now);
            const selected = cell.iso === selectedIso;
            const isToday = cell.iso === today;
            return (
              <Pressable
                key={cell.iso}
                accessibilityRole="button"
                accessibilityLabel={`${cell.day} de ${monthTitle(view.year, view.month)}${isToday ? ", hoje" : ""}`}
                accessibilityState={{ disabled: !enabled, selected }}
                testID={`${testID}-day-${cell.iso}`}
                disabled={!enabled}
                onPress={() => onSelect(cell.iso)}
                style={{
                  flex: 1,
                  height: 40,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: tokens.light.radius,
                  borderWidth: isToday ? 1 : 0,
                  borderColor: colors.primary,
                  backgroundColor: selected ? colors.primary : colors.card,
                  opacity: enabled ? 1 : 0.35,
                }}
              >
                <Text style={{ color: selected ? colors.primaryForeground : colors.foreground, fontWeight: isToday ? tokens.typography.semibold : undefined }}>{cell.day}</Text>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
