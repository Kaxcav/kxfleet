import { Text, View } from "react-native";

import { Button, Field, Icon } from "../../../ui/components";
import { tokens, useColors } from "../../../ui/theme";
import type { ItemProps } from "./types";

/** Observação e foto exigidas quando a resposta do item é de atenção/NOK; abrem assim que a pessoa marca "Não OK". */
export function AttentionExtras({ item, sectionCode, answer, photos, onChange, onAddPhoto, showNote = true }: ItemProps & { showNote?: boolean }) {
  const colors = useColors();
  if (!answer) return null;
  const photoRequired = Boolean(item.photo_required_on_nok);
  const photoMissing = photoRequired && photos.length === 0;
  return (
    <View style={{ gap: tokens.spacing[3] }}>
      {showNote ? (
        <Field
          label="Observação da não conformidade"
          testID={`note-${sectionCode}-${item.code}`}
          value={answer.valueText ?? ""}
          onChangeText={(value) => onChange({ ...answer, valueText: value })}
          placeholder="Descreva o que foi encontrado"
          hint="Obrigatória: escreva o que está errado."
          multiline
          autoCapitalize="sentences"
        />
      ) : null}
      <Button
        label={photos.length ? `Adicionar outra foto (${photos.length})` : photoRequired ? "Tirar foto obrigatória" : "Adicionar foto"}
        testID={`photo-${sectionCode}-${item.code}`}
        variant="secondary"
        icon="camera-outline"
        onPress={onAddPhoto}
      />
      {photoRequired ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: tokens.spacing[2] }}>
          <Icon name={photoMissing ? "alert-circle-outline" : "checkmark-circle"} size={16} color={photoMissing ? colors.destructive : colors.mutedForeground} />
          <Text style={{ color: photoMissing ? colors.destructive : colors.mutedForeground, fontSize: tokens.typography.size14, flex: 1 }}>
            {photoMissing ? "Falta a foto deste item." : "Foto guardada."}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
