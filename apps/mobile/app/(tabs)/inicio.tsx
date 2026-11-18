import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { countPending, listDrafts } from "../../src/db/database";
import { fillRoute } from "../../src/features/vistoria/entry";
import { synchronize } from "../../src/sync";
import { useAppStore } from "../../src/store/app";
import type { InspectionDraft } from "../../src/types";
import { Badge, Button, Card, Header, Message, OfflineBanner, Screen } from "../../src/ui/components";
import { tokens, useColors } from "../../src/ui/theme";

export default function HomeScreen() {
  const router = useRouter();
  const colors = useColors();
  const online = useAppStore((state) => state.online);
  const queue = useAppStore((state) => state.queue);
  const setQueue = useAppStore((state) => state.setQueue);
  const syncing = useAppStore((state) => state.syncing);
  const setSyncing = useAppStore((state) => state.setSyncing);
  const session = useAppStore((state) => state.session);
  const access = useAppStore((state) => state.access);
  const [drafts, setDrafts] = useState<InspectionDraft[]>([]);
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
    setDrafts(await listDrafts());
    setQueue(await countPending());
  }, [setQueue]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  const sync = async () => {
    setMessage("");
    setSyncing(true);
    try {
      await synchronize(online, true);
      setMessage("Dados e fila atualizados.");
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "Falha ao sincronizar. Tente novamente.");
    } finally {
      setSyncing(false);
      await refresh();
    }
  };

  const active = drafts.filter((draft) => ["draft", "in_progress", "completed"].includes(draft.status));
  const rejected = drafts.filter((draft) => draft.status === "rejected");

  return (
    <Screen>
      <Header title={`Olá, ${session?.user.name.split(" ")[0] ?? "motorista"}`} subtitle="Suas vistorias ficam salvas neste aparelho." />
      {!online ? <OfflineBanner /> : null}
      <Card>
        <View style={{ flexDirection: "row", gap: tokens.spacing[2], flexWrap: "wrap" }}>
          <Badge label={`${queue.checklists} checklists na fila`} intent={queue.checklists ? "warn" : "ok"} />
          <Badge label={`${queue.photos} fotos pendentes`} intent={queue.photos ? "warn" : "ok"} />
        </View>
        <Button label="Iniciar vistoria" testID="start-inspection" onPress={() => router.push("/vistoria/veiculo")} />
        <Button label="Sincronizar agora" testID="sync-now" variant="secondary" onPress={() => void sync()} loading={syncing} disabled={!online} />
        {message ? <Message text={message} /> : null}
      </Card>
      {rejected.length > 0 ? (
        <Card>
          <Text accessibilityRole="header" style={{ color: colors.destructive, fontSize: tokens.typography.size18, fontWeight: tokens.typography.semibold }}>Precisa de atenção</Text>
          {rejected.map((draft) => (
            <Pressable
              key={draft.id}
              accessibilityRole="button"
              accessibilityLabel={`Vistoria rejeitada: ${draft.rejectionMessage ?? "motivo não informado"}`}
              onPress={() => router.push({ pathname: "/vistoria/[id]/enviado", params: { id: draft.id } })}
              style={{ minHeight: 48, justifyContent: "center" }}
            >
              <Text style={{ color: colors.foreground }}>{draft.vehicles[0]?.plate ?? "Veículo"}</Text>
              <Text style={{ color: colors.destructive }}>{draft.rejectionMessage ?? "O servidor recusou esta vistoria."}</Text>
            </Pressable>
          ))}
        </Card>
      ) : null}
      <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: tokens.typography.size18, fontWeight: tokens.typography.semibold }}>Em andamento</Text>
      {active.length === 0 ? <Message text="Nenhuma vistoria em andamento. Toque em Iniciar vistoria para começar." /> : null}
      {active.map((draft) => (
        <Card key={draft.id}>
          <Text style={{ color: colors.foreground, fontSize: tokens.typography.size18, fontWeight: tokens.typography.semibold }}>{draft.vehicles[0]?.plate ?? "Veículo"}</Text>
          <Text style={{ color: colors.mutedForeground }}>{draft.templateName} · {Object.keys(draft.answers).length} respostas</Text>
          <Button
            label="Continuar vistoria"
            testID={`continue-${draft.id}`}
            variant="secondary"
            onPress={() => {
              if (draft.status === "completed") {
                router.push({ pathname: "/vistoria/[id]/finalizar", params: { id: draft.id } });
              } else {
                router.push(fillRoute(draft, access));
              }
            }}
          />
        </Card>
      ))}
    </Screen>
  );
}
