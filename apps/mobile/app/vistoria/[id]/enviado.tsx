import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { v7 as uuidv7 } from "uuid";

import { getDraft, saveDraft } from "../../../src/db/database";
import { historyVisible, usesOnePerScreen } from "../../../src/features/access/appAccess";
import { cloneForCorrection, needsCorrection } from "../../../src/features/envio/correct";
import { describeRejection } from "../../../src/features/envio/rejection";
import { fillRoute } from "../../../src/features/vistoria/entry";
import { useAppStore } from "../../../src/store/app";
import { runOutbox } from "../../../src/sync/outbox";
import type { InspectionDraft } from "../../../src/types";
import { ActionBar, Button, Card, Icon, Message, OfflineBanner, Screen, StatusChip } from "../../../src/ui/components";
import { TEXTOS } from "../../../src/ui/textos";
import { tokens, useColors } from "../../../src/ui/theme";

export default function SentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colors = useColors();
  const online = useAppStore((state) => state.online);
  const access = useAppStore((state) => state.access);
  const [draft, setDraft] = useState<InspectionDraft>();
  const [error, setError] = useState("");
  const [correcting, setCorrecting] = useState(false);

  const refresh = useCallback(async () => {
    if (online) await runOutbox(true).catch(() => undefined);
    setDraft(await getDraft(id));
  }, [id, online]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  const synced = draft?.status === "synced";
  const rejected = draft?.status === "rejected";
  const badge = synced ? "Enviado ✓" : rejected ? "O sistema não aceitou" : "Esperando para enviar";
  // Formulário "uma questão por tela": a plataforma anterior mostra só o sucesso; offline mantém a linha de espera.
  const onePerScreen = draft ? usesOnePerScreen(draft.schema, access) : false;
  const explanation = rejected ? describeRejection(draft.rejectionCode) : undefined;
  const title = synced
    ? onePerScreen ? "Formulário enviado com sucesso!" : "Checklist enviado!"
    : explanation?.title ?? "Guardado neste aparelho";
  const message = synced
    ? "Recebemos seu checklist. As fotos ainda estão subindo; pode usar o celular normalmente."
    : explanation
      ? `${explanation.reason} O que fazer: ${explanation.action}`
      : "Seu checklist está guardado no celular e será enviado quando houver internet. Você não precisa fazer nada.";

  // "Corrigir e enviar de novo": cria um rascunho NOVO com as mesmas respostas; o recusado fica guardado como está.
  const correct = async () => {
    if (!draft) return;
    setCorrecting(true);
    setError("");
    try {
      const existing = draft.correctedBy ? await getDraft(draft.correctedBy) : undefined;
      if (existing) {
        // A correção já existe: reabre onde ela está (em andamento, pronta para enviar ou já enviada).
        if (existing.status === "draft" || existing.status === "in_progress") router.replace(fillRoute(existing, access));
        else if (existing.status === "completed") router.replace({ pathname: "/vistoria/[id]/finalizar", params: { id: existing.id } });
        else router.replace({ pathname: "/vistoria/[id]/enviado", params: { id: existing.id } });
        return;
      }
      const clone = cloneForCorrection(draft, { newId: uuidv7(), nextId: uuidv7, now: new Date().toISOString() });
      await saveDraft(clone);
      await saveDraft({ ...draft, correctedBy: clone.id });
      router.replace(fillRoute(clone, access));
    } catch {
      setError("Não foi possível abrir o checklist para corrigir. Tente de novo; o checklist recusado continua guardado.");
    } finally {
      setCorrecting(false);
    }
  };

  const tone = synced ? colors.statusOk : rejected ? colors.destructive : colors.mutedForeground;
  const iconName = synced ? "checkmark-circle" : rejected ? "close-circle" : "time-outline";
  // Próximo passo: recusado corrige; os demais começam outro checklist.
  const footer = (
    <ActionBar
      {...(draft && rejected
        ? {
          label: needsCorrection(draft) ? "Corrigir e enviar de novo" : "Abrir a correção",
          icon: "create-outline" as const,
          testID: "correct-and-resend",
          onPress: () => void correct(),
          loading: correcting,
        }
        : {
          label: TEXTOS.novoChecklist,
          icon: "add-circle-outline" as const,
          testID: "new-checklist",
          onPress: () => router.replace("/vistoria/veiculo"),
        })}
      secondary={(
        <>
          {!synced && !rejected ? <Button label="Tentar enviar agora" testID="retry-send" variant="secondary" icon="refresh" onPress={() => void refresh()} disabled={!online} /> : null}
          {historyVisible(access) ? <Button label="Ver meus checklists" testID="sent-history" variant="secondary" icon="list-outline" onPress={() => router.replace("/(tabs)/historico")} /> : null}
          <Button label="Voltar ao início" testID="back-home" variant="ghost" icon="home-outline" onPress={() => router.replace("/(tabs)/inicio")} />
        </>
      )}
    />
  );

  return (
    <Screen style={{ justifyContent: "center" }} footer={footer}>
      {!online && !synced && !rejected ? <OfflineBanner /> : null}
      <Card>
        <View style={{ alignItems: "center", gap: tokens.spacing[2] }}>
          <Icon name={iconName} size={56} color={tone} />
          <StatusChip status={synced ? "ok" : rejected ? "fail" : "pending"} label={badge} />
        </View>
        <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: tokens.typography.size24, fontWeight: tokens.typography.semibold, textAlign: "center" }}>{title}</Text>
        {onePerScreen && synced ? null : <Text style={{ color: rejected ? colors.destructive : colors.mutedForeground, fontSize: tokens.typography.size16, lineHeight: 24, textAlign: "center" }}>{message}</Text>}
        {explanation?.supportCode ? <Message text={`Código para o suporte: ${explanation.supportCode}`} /> : null}
        {error ? <Message text={error} error /> : null}
      </Card>
    </Screen>
  );
}
