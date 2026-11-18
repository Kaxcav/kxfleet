import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { listDrafts } from "../../src/db/database";
import { historyVisible } from "../../src/features/access/appAccess";
import { fillRoute } from "../../src/features/vistoria/entry";
import type { InspectionDraft } from "../../src/types";
import { Badge, Card, Header, Message, OfflineBanner, Screen } from "../../src/ui/components";
import { tokens, useColors } from "../../src/ui/theme";
import { useAppStore } from "../../src/store/app";

function statusLabel(status: InspectionDraft["status"]): string {
  const labels: Record<InspectionDraft["status"], string> = {
    draft: "Rascunho",
    in_progress: "Em andamento",
    completed: "Concluída",
    queued: "Na fila",
    syncing: "Sincronizando",
    synced: "Enviado",
    failed: "Aguardando nova tentativa",
    rejected: "Precisa de atenção",
  };
  return labels[status];
}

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
        <Header title="Histórico" />
        <Message text="Esta função foi desligada pela sua empresa." />
      </Screen>
    );
  }

  return (
    <Screen>
      <Header title="Histórico" subtitle="Vistorias locais e já aceitas pelo servidor." />
      {!online ? <OfflineBanner /> : null}
      {drafts.length === 0 ? <Message text="Nenhuma vistoria registrada neste aparelho." /> : null}
      {drafts.map((draft) => {
        const intent = draft.status === "synced" ? "ok" : draft.status === "rejected" ? "fail" : draft.status === "failed" || draft.status === "queued" ? "warn" : "neutral";
        return (
          <Pressable
            key={draft.id}
            accessibilityRole="button"
            accessibilityLabel={`Abrir vistoria de ${draft.vehicles[0]?.plate ?? "veículo"}, status ${statusLabel(draft.status)}`}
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
                <Badge label={statusLabel(draft.status)} intent={intent} />
              </View>
              <Text style={{ color: colors.mutedForeground }}>{new Date(draft.updatedAt).toLocaleString("pt-BR")}</Text>
              {draft.rejectionMessage ? <Text style={{ color: colors.destructive }}>{draft.rejectionMessage}</Text> : null}
            </Card>
          </Pressable>
        );
      })}
    </Screen>
  );
}
