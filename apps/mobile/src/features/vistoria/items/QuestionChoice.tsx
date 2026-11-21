import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { Button, Field, Icon } from "../../../ui/components";
import { tokens, useColors } from "../../../ui/theme";
import { deriveAnswer } from "../answers";
import { autoAdvances, choiceAnswer, filterOptions, toggleSingle, twoButtonLayout } from "../choiceUi";
import { AttentionExtras } from "./AttentionExtras";
import type { ItemProps } from "./types";

/**
 * Escolha única no fluxo "uma questão por tela": dois botões grandes (2 opções), lista com `Pesquisar`
 * (dropdown) ou lista de botões. Single_choice de até 2 opções e dropdown avançam sozinhos (decisão em choiceUi).
 */
export function QuestionChoice(props: ItemProps) {
  const { item, sectionCode, answer, onChange, onAutoAdvance } = props;
  const colors = useColors();
  const [query, setQuery] = useState("");
  const options = item.options ?? [];
  const chosen = answer?.valueOptions ?? [];
  const dropdown = item.type === "dropdown";
  const two = twoButtonLayout(item);

  const pick = (code: string) => {
    const next = dropdown ? toggleSingle(chosen, code) : [code];
    const nextAnswer = choiceAnswer(item, sectionCode, answer, next);
    onChange(nextAnswer);
    if (autoAdvances(item, next.includes(code))) onAutoAdvance?.(nextAnswer);
  };

  // Sem campo de observação aqui (a plataforma anterior não tem); só o botão de foto
  // quando o item exige foto na resposta de atenção.
  const extras = answer && item.photo_required_on_nok && deriveAnswer(item, answer) === "nok"
    ? <AttentionExtras {...props} showNote={false} />
    : null;

  if (two) {
    const big = (option: typeof two.left, warning: boolean) => {
      const selected = chosen.includes(option.code);
      return (
        <Pressable
          key={option.code}
          accessibilityRole="button"
          accessibilityLabel={option.label}
          accessibilityState={{ selected }}
          testID={`option-${sectionCode}-${item.code}-${option.code}`}
          onPress={() => pick(option.code)}
          style={{
            flex: 1,
            minHeight: 96,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: tokens.light.radius,
            borderWidth: selected ? 3 : 1,
            borderColor: selected ? colors.foreground : colors.border,
            backgroundColor: warning ? colors.destructive : colors.secondary,
            padding: tokens.spacing[3],
          }}
        >
          <Icon name={selected ? "checkmark-circle" : "ellipse-outline"} size={22} color={warning ? colors.destructiveForeground : colors.secondaryForeground} />
          <Text maxFontSizeMultiplier={1.4} style={{ fontSize: tokens.typography.size18, fontWeight: tokens.typography.semibold, textAlign: "center", color: warning ? colors.destructiveForeground : colors.secondaryForeground }}>
            {option.label}
          </Text>
        </Pressable>
      );
    };
    return (
      <>
        <View style={{ flexDirection: "row", gap: tokens.spacing[3] }}>
          {big(two.left, two.leftIsWarning)}
          {big(two.right, false)}
        </View>
        {extras}
      </>
    );
  }

  const visible = dropdown ? filterOptions(options, query) : options;
  return (
    <>
      {dropdown ? <Field label="Pesquisar" testID={`search-${sectionCode}-${item.code}`} value={query} onChangeText={setQuery} autoCapitalize="none" /> : null}
      <View style={{ gap: tokens.spacing[2] }}>
        {visible.map((option) => {
          const selected = chosen.includes(option.code);
          return (
            <Button
              key={option.code}
              label={`${dropdown ? (selected ? "◉ " : "○ ") : selected ? "✓ " : ""}${option.label}`}
              testID={`option-${sectionCode}-${item.code}-${option.code}`}
              variant={selected ? "primary" : "secondary"}
              onPress={() => pick(option.code)}
            />
          );
        })}
      </View>
      {extras}
    </>
  );
}
