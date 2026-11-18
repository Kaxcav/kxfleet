import { Button, Field } from "../../../ui/components";
import type { ItemProps } from "./types";

/** Observação e foto exigidas quando a resposta do item é de atenção/NOK. */
export function AttentionExtras({ item, sectionCode, answer, photos, onChange, onAddPhoto, showNote = true }: ItemProps & { showNote?: boolean }) {
  if (!answer) return null;
  return (
    <>
      {showNote ? (
        <Field
          label="Observação da não conformidade"
          testID={`note-${sectionCode}-${item.code}`}
          value={answer.valueText ?? ""}
          onChangeText={(value) => onChange({ ...answer, valueText: value })}
          placeholder="Descreva o que foi encontrado"
          multiline
        />
      ) : null}
      <Button
        label={photos.length ? `Adicionar outra foto (${photos.length})` : item.photo_required_on_nok ? "Tirar foto obrigatória" : "Adicionar foto"}
        testID={`photo-${sectionCode}-${item.code}`}
        variant="secondary"
        onPress={onAddPhoto}
      />
    </>
  );
}
