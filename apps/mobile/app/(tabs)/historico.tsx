import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { listDrafts } from "../../src/db/database";
import { historyVisible } from "../../src/features/access/appAccess";
import { describeRejection } from "../../src/features/envio/rejection";
import { fillRoute } from "../../src/features/vistoria/entry";
import type { InspectionDraft } from "../../src/types";
import { Badge, Card, Header, Message, OfflineBanner, Screen } from "../../src/ui/components";
import { formatDateTime, SITUACAO_CHECKLIST, situacaoIntent, TEXTOS } from "../../src/ui/textos";
import { tokens, useColors } from "../../src/ui/theme";
import { useAppStore } from "../../src/store/app";

export default function HistoryScreen() {
  const router = useRouter();
  const colors = useColors();
  const online = useAppStore((state) => state.online);
  const access = useAppStore((state) => state.access);
  const [drafts, setDrafts] = useState<InspectionDraft[]>([]);
  useFocusEffect(useCallback(() => { void listDrafts().then(setDrafts); }, []));

  // Chave app.checklists_realizados desligada: a aba some; abrir a rota direto só informa (nada é apagado).
  if (!historyVisible(access)) {
    return (
      <Screen>
        <Header title="Checklists realizados" />
        <Message text={TEXTOS.funcaoDesligada} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Header title="Checklists realizados" subtitle="Seus checklists neste aparelho e os que já foram enviados." />
      {!online ? <OfflineBanner /> : null}
      {drafts.length === 0 ? <Message text="Você ainda não fez nenhum checklist neste aparelho. Toque em Novo checklist, no Início, para começar." /> : null}
      {drafts.map((draft) => {
        const plate = draft.vehicles[0]?.plate ?? "veículo";
        const situacao = SITUACAO_CHECKLIST[draft.status];
        return (
          <Pressable
            key={draft.id}
            accessibilityRole="button"
            accessibilityLabel={`Abrir checklist de ${plate}, situação: ${situacao}`}
            testID={`history-${draft.id}`}
            onPress={() => {
              if (["queued", "syncing", "synced", "failed", "rejected"].includes(draft.status)) {
                router.push({ pathname: "/vistoria/[id]/enviado", params: { id: draft.id } });
              } else if (draft.status === "completed") {
                router.push({ pathname: "/vistoria/[id]/finalizar", params: { id: draft.id } });
              } else {
                router.push(fillRoute(draft, access));
              }
            }}
          >
            <Card>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: tokens.spacing[2] }}>
                <Text style={{ color: colors.foreground, fontSize: tokens.typography.size18, fontWeight: tokens.typography.semibold }}>{draft.vehicles[0]?.plate ?? "Veículo"}</Text>
                <Badge label={situacao} intent={situacaoIntent(draft.status)} />
              </View>
              <Text style={{ color: colors.mutedForeground }}>{draft.templateName} · {formatDateTime(draft.updatedAt)}</Text>
              {draft.status === "rejected" ? (
                <Text style={{ color: colors.destructive }}>
                  {describeRejection(draft.rejectionCode).reason}
                  {draft.correctedBy ? " Já corrigido e enviado de novo como outro checklist." : " Toque para corrigir."}
                </Text>
              ) : null}
            </Card>
          </Pressable>
        );
      })}
    </Screen>
  );
}
