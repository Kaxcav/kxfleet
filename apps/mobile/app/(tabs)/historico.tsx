import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, View } from "react-native";

import { listDrafts } from "../../src/db/database";
import { historyVisible } from "../../src/features/access/appAccess";
import { historicoDeEnviados } from "../../src/features/conta/telas";
import { describeRejection } from "../../src/features/envio/rejection";
import { fillRoute } from "../../src/features/vistoria/entry";
import type { InspectionDraft } from "../../src/types";
import { draftStatusTone, EmptyState, Header, ListItem, Message, OfflineBanner, Screen, TAB_SCREEN_EDGES } from "../../src/ui/components";
import { formatDateTime, SITUACAO_CHECKLIST, TEXTOS } from "../../src/ui/textos";
import { tokens } from "../../src/ui/theme";
import { useAppStore } from "../../src/store/app";

export default function HistoryScreen() {
  const router = useRouter();
  const online = useAppStore((state) => state.online);
  const access = useAppStore((state) => state.access);
  const [drafts, setDrafts] = useState<InspectionDraft[]>([]);
  useFocusEffect(useCallback(() => { void listDrafts().then(setDrafts); }, []));

  // Chave app.checklists_realizados desligada: a aba some; abrir a rota direto só informa (nada é apagado).
  if (!historyVisible(access)) {
    return (
      <Screen edges={TAB_SCREEN_EDGES}>
        <Header title="Checklists realizados" />
        <Message text={TEXTOS.funcaoDesligada} />
      </Screen>
    );
  }

  // Só o que já saiu de rascunho (na fila, enviado, recusado); o que está em andamento fica no Início.
  const enviados = historicoDeEnviados(drafts);

  const open = (draft: InspectionDraft) => {
    if (["queued", "syncing", "synced", "failed", "rejected"].includes(draft.status)) {
      router.push({ pathname: "/vistoria/[id]/enviado", params: { id: draft.id } });
    } else if (draft.status === "completed") {
      router.push({ pathname: "/vistoria/[id]/finalizar", params: { id: draft.id } });
    } else {
      router.push(fillRoute(draft, access));
    }
  };

  return (
    <Screen scroll={false} edges={TAB_SCREEN_EDGES}>
      <FlatList
        style={{ flex: 1 }}
        data={enviados}
        keyExtractor={(draft) => draft.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: tokens.spacing[3], flexGrow: 1 }}
        ItemSeparatorComponent={undefined}
        ListHeaderComponent={(
          <View style={{ gap: tokens.spacing[3], marginBottom: tokens.spacing[1] }}>
            <Header title="Checklists realizados" subtitle="Os que já saíram do rascunho: esperando internet, enviados ou recusados." />
            {!online ? <OfflineBanner /> : null}
          </View>
        )}
        ListEmptyComponent={(
          <EmptyState
            testID="historico-vazio"
            icon="time-outline"
            title="Nenhum checklist enviado ainda"
            description="Toque em Novo checklist, no Início, para começar."
          />
        )}
        initialNumToRender={12}
        windowSize={7}
        renderItem={({ item: draft }) => {
          const plate = draft.vehicles[0]?.plate ?? "Veículo";
          const situacao = SITUACAO_CHECKLIST[draft.status];
          const rejeitado = draft.status === "rejected"
            ? ` · ${describeRejection(draft.rejectionCode).reason}${draft.correctedBy ? " Já corrigido e enviado de novo como outro checklist." : " Toque para corrigir."}`
            : "";
          return (
            <ListItem
              testID={`history-${draft.id}`}
              icon="clipboard-outline"
              title={plate}
              tabularTitle
              subtitle={`${draft.templateName} · ${formatDateTime(draft.updatedAt)}${rejeitado}`}
              status={draftStatusTone(draft.status)}
              statusLabel={situacao}
              accessibilityLabel={`Abrir checklist de ${plate}, situação: ${situacao}`}
              onPress={() => open(draft)}
            />
          );
        }}
      />
    </Screen>
  );
}
