import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

import { Field } from "../../../ui/components";
import { tokens, useColors } from "../../../ui/theme";
import { formatQuantity, MAX_FREE_TEXT, type PartRow, parseQuantity, readOperation, readPartRows, sanitizeQuantityInput, stepQuantity } from "../freeObject";
import { baseAnswer, type ItemProps } from "./types";

/** part_items ("Itens") e change_operation ("Mudar Operação"): editores estruturados (SPEC onda 4 B). */
export function FreeObjectItem(props: ItemProps) {
  return props.item.type === "part_items" ? <PartItemsEditor {...props} /> : <OperationEditor {...props} />;
}

function OperationEditor({ item, sectionCode, answer, onChange }: ItemProps) {
  const value = readOperation(answer);
  const set = (patch: Partial<typeof value>) => onChange(baseAnswer(sectionCode, item, { valueJson: { ...value, ...patch } }));
  return (
    <>
      <Field label="Operação" testID={`value-${sectionCode}-${item.code}`} value={value.operation} onChangeText={(operation) => set({ operation })} autoCapitalize="sentences" maxLength={MAX_FREE_TEXT} />
      <Field label="Checklist" testID={`value-${sectionCode}-${item.code}-checklist`} value={value.checklist} onChangeText={(checklist) => set({ checklist })} autoCapitalize="sentences" maxLength={MAX_FREE_TEXT} />
    </>
  );
}

function SmallButton({ label, accessibilityLabel, testID, onPress }: { label: string; accessibilityLabel: string; testID: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      onPress={onPress}
      style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: tokens.light.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.secondary }}
    >
      <Text style={{ color: colors.secondaryForeground, fontSize: tokens.typography.size18, fontWeight: tokens.typography.semibold }}>{label}</Text>
    </Pressable>
  );
}

function PartItemsEditor({ item, sectionCode, answer, onChange }: ItemProps) {
  const colors = useColors();
  const stored = readPartRows(answer);
  // Sem linha gravada, mostra uma linha em branco (quantidade 1); ela só é gravada na primeira edição.
  const rows: PartRow[] = stored.length > 0 ? stored : [{ description: "", quantity: 1 }];
  // Texto da quantidade que está sendo digitada (permite "1," sem o valor pular).
  const [editing, setEditing] = useState<{ index: number; text: string } | undefined>();
  const save = (next: PartRow[]) => onChange(baseAnswer(sectionCode, item, { valueJson: { items: next } }));
  const update = (index: number, patch: Partial<PartRow>) => save(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  const prefix = `${sectionCode}-${item.code}`;
  const input = { borderWidth: 1, borderColor: colors.input, borderRadius: tokens.light.radius, backgroundColor: colors.card, color: colors.foreground, paddingHorizontal: tokens.spacing[3], minHeight: 44 } as const;

  return (
    <View style={{ gap: tokens.spacing[3] }}>
      {rows.map((row, index) => (
        <View key={index} style={{ gap: tokens.spacing[2] }}>
          <TextInput
            accessibilityLabel={`Descrição do item ${index + 1}`}
            testID={index === 0 ? `value-${prefix}` : `part-desc-${prefix}-${index}`}
            value={row.description}
            onChangeText={(description) => update(index, { description })}
            placeholder="Digitar..."
            placeholderTextColor={colors.mutedForeground}
            autoCapitalize="sentences"
            maxLength={MAX_FREE_TEXT}
            maxFontSizeMultiplier={1.5}
            style={input}
          />
          <View style={{ flexDirection: "row", alignItems: "center", gap: tokens.spacing[2] }}>
            <SmallButton label="-" accessibilityLabel={`Diminuir quantidade do item ${index + 1}`} testID={`part-minus-${prefix}-${index}`} onPress={() => { setEditing(undefined); update(index, { quantity: stepQuantity(row.quantity, -1) }); }} />
            <TextInput
              accessibilityLabel={`Quantidade do item ${index + 1}`}
              testID={`part-qty-${prefix}-${index}`}
              value={editing?.index === index ? editing.text : formatQuantity(row.quantity)}
              onFocus={() => setEditing({ index, text: formatQuantity(row.quantity) })}
              onBlur={() => setEditing(undefined)}
              onChangeText={(text) => {
                const clean = sanitizeQuantityInput(text);
                setEditing({ index, text: clean });
                update(index, { quantity: parseQuantity(clean) });
              }}
              keyboardType="decimal-pad"
              maxFontSizeMultiplier={1.5}
              style={{ ...input, flex: 1, textAlign: "center" }}
            />
            <SmallButton label="+" accessibilityLabel={`Aumentar quantidade do item ${index + 1}`} testID={`part-plus-${prefix}-${index}`} onPress={() => { setEditing(undefined); update(index, { quantity: stepQuantity(row.quantity, 1) }); }} />
            {rows.length > 1 || stored.length > 0 ? (
              <SmallButton label="×" accessibilityLabel={`Remover o item ${index + 1}`} testID={`part-remove-${prefix}-${index}`} onPress={() => { setEditing(undefined); save(rows.filter((_, at) => at !== index)); }} />
            ) : null}
          </View>
        </View>
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Adicionar item"
        testID={`part-add-${prefix}`}
        onPress={() => { setEditing(undefined); save([...rows, { description: "", quantity: 1 }]); }}
        style={{ alignItems: "center", justifyContent: "center", minHeight: 44, borderRadius: tokens.light.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.secondary }}
      >
        <Text style={{ color: colors.secondaryForeground, fontSize: tokens.typography.size18, fontWeight: tokens.typography.semibold }}>+</Text>
      </Pressable>
    </View>
  );
}
