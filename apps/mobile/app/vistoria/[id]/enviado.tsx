import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Text } from "react-native";

import { getDraft } from "../../../src/db/database";
import { usesOnePerScreen } from "../../../src/features/access/appAccess";
import { useAppStore } from "../../../src/store/app";
import { runOutbox } from "../../../src/sync/outbox";
import type { InspectionDraft } from "../../../src/types";
import { Badge, Button, Card, Message, OfflineBanner, Screen } from "../../../src/ui/components";
import { tokens, useColors } from "../../../src/ui/theme";

export default function SentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colors = useColors();
  const online = useAppStore((state) => state.online);
  const [draft, setDraft] = useState<InspectionDraft>();

  const refresh = useCallback(async () => {
    if (online) await runOutbox(true).catch(() => undefined);
    setDraft(await getDraft(id));
  }, [id, online]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  const synced = draft?.status === "synced";
  const rejected = draft?.status === "rejected";
  const badge = synced ? "Enviado ✓" : rejected ? "Precisa de atenção" : "Na fila";
  // Formulário "uma questão por tela": a plataforma anterior mostra só o sucesso; offline mantém a linha de fila.
  const access = useAppStore((state) => state.access);
  const onePerScreen = draft ? usesOnePerScreen(draft.schema, access) : false;
  const title = onePerScreen && !rejected ? "Formulário enviado com sucesso!" : badge;
  const message = synced
    ? "A vistoria foi aceita pelo servidor. As fotos continuam sendo enviadas em segundo plano."
    : rejected
      ? draft.rejectionMessage ?? "O servidor recusou a vistoria por validação."
      : "A vistoria está protegida neste aparelho e será enviada quando houver sinal.";

  return (
    <Screen style={{ justifyContent: "center" }}>
      {!online && !synced && !rejected ? <OfflineBanner /> : null}
      <Card>
        <Badge label={badge} intent={synced ? "ok" : rejected ? "fail" : "warn"} />
        <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: tokens.typography.size24, fontWeight: tokens.typography.semibold }}>{title}</Text>
        {onePerScreen && synced ? null : <Text style={{ color: rejected ? colors.destructive : colors.mutedForeground, fontSize: tokens.typography.size16, lineHeight: 24 }}>{message}</Text>}
        {draft?.rejectionCode ? <Message text={`Código: ${draft.rejectionCode}`} /> : null}
        <Button label="Ver histórico" testID="sent-history" onPress={() => router.replace("/(tabs)/historico")} />
        <Button label="Voltar ao início" variant="secondary" onPress={() => router.replace("/(tabs)/inicio")} />
        {!synced && !rejected ? <Button label="Tentar sincronizar" variant="secondary" onPress={() => void refresh()} disabled={!online} /> : null}
      </Card>
    </Screen>
  );
}
