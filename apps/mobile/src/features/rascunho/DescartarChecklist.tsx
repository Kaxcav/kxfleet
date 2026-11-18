import { useState } from "react";
import { Text, View } from "react-native";

import { Button, Message } from "../../ui/components";
import { DESCARTAR, descartarPergunta, TEXTOS } from "../../ui/textos";
import { tokens, useColors } from "../../ui/theme";
import { descartarChecklist } from "./limpeza";

/**
 * "Descartar checklist" em dois toques: o primeiro abre a confirmação (diz o que será apagado), o segundo,
 * no botão com o verbo, apaga. Só aparece para checklist que ainda não foi para envio (o banco confere de novo).
 */
export function DescartarChecklist({ draftId, plate, answered, onDiscarded }: {
  draftId: string;
  plate?: string | undefined;
  answered: number;
  onDiscarded: () => void;
}) {
  const colors = useColors();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const confirm = async () => {
    setBusy(true);
    setProblem("");
    const result = await descartarChecklist(draftId);
    setBusy(false);
    if (result.ok) onDiscarded();
    else {
      setProblem(result.reason);
      setAsking(false);
    }
  };

  if (!asking) {
    return (
      <View style={{ gap: tokens.spacing[2] }}>
        <Button label={DESCARTAR.acao} testID={`discard-${draftId}`} variant="ghost" onPress={() => { setProblem(""); setAsking(true); }} />
        {problem ? <Message text={problem} error /> : null}
      </View>
    );
  }
  return (
    <View accessibilityRole="alert" testID={`discard-dialog-${draftId}`} style={{ gap: tokens.spacing[2], borderWidth: 1, borderColor: colors.destructive, borderRadius: tokens.light.radius, padding: tokens.spacing[3] }}>
      <Text accessibilityRole="header" style={{ color: colors.foreground, fontWeight: tokens.typography.semibold }}>{DESCARTAR.titulo}</Text>
      <Text style={{ color: colors.mutedForeground, lineHeight: 21 }}>{descartarPergunta(plate, answered)}</Text>
      <Button label={DESCARTAR.confirmar} testID={`discard-confirm-${draftId}`} variant="danger" loading={busy} onPress={() => void confirm()} />
      <Button label={TEXTOS.cancelar} testID={`discard-cancel-${draftId}`} variant="secondary" disabled={busy} onPress={() => setAsking(false)} />
    </View>
  );
}
