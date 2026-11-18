import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { countPending, listDrafts } from "../../src/db/database";
import { needsCorrection } from "../../src/features/envio/correct";
import { REJECTION_TITLE } from "../../src/features/envio/rejection";
import { describeSend } from "../../src/features/envio/sendState";
import { dismissIntro, INTRO_TITLE, introCards, shouldShowIntro } from "../../src/features/primeiroUso/comoFunciona";
import { DescartarChecklist } from "../../src/features/rascunho/DescartarChecklist";
import { metaStore } from "../../src/features/primeiroUso/store";
import { fillRoute } from "../../src/features/vistoria/entry";
import { synchronize } from "../../src/sync";
import { useAppStore } from "../../src/store/app";
import type { InspectionDraft } from "../../src/types";
import { Badge, Button, Card, Header, Message, OfflineBanner, Screen } from "../../src/ui/components";
import { contarChecklists, contarRespostas, DESCARTAR, TEXTOS } from "../../src/ui/textos";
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
  const [showIntro, setShowIntro] = useState(false);
  const userId = session?.user.id;

  const refresh = useCallback(async () => {
    setDrafts(await listDrafts());
    const pending = await countPending();
    setQueue(pending);
    if (userId) setShowIntro(await shouldShowIntro(metaStore, userId));
    return pending;
  }, [setQueue, userId]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  const sync = async () => {
    setMessage("");
    setSyncing(true);
    let failed = false;
    try {
      await synchronize(online, true);
    } catch {
      failed = true;
    } finally {
      setSyncing(false);
    }
    const pending = await refresh();
    if (failed) setMessage(TEXTOS.falhaAoEnviar);
    else if (pending.checklists > 0) setMessage(`${contarChecklists(pending.checklists)} ${pending.checklists === 1 ? "continua" : "continuam"} esperando internet.`);
    else setMessage(TEXTOS.atualizadoComSucesso);
  };

  const dismiss = async () => {
    if (userId) await dismissIntro(metaStore, userId);
    setShowIntro(false);
  };

  const active = drafts.filter((draft) => ["draft", "in_progress", "completed"].includes(draft.status));
  const rejected = drafts.filter(needsCorrection);
  const state = describeSend({ waiting: queue.checklists, photos: queue.photos, rejected: rejected.length, syncing, online });
  const hasPending = state.kind === "waiting" || state.kind === "photos" || state.kind === "sending";

  return (
    <Screen>
      <Header title={`Olá, ${session?.user.name.split(" ")[0] ?? "colega"}`} subtitle="Seus checklists ficam salvos neste aparelho até serem enviados." />
      {!online ? <OfflineBanner /> : null}
      <Button label={TEXTOS.novoChecklist} testID="start-inspection" large onPress={() => router.push("/vistoria/veiculo")} />
      {showIntro ? (
        <Card>
          <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: tokens.typography.size18, fontWeight: tokens.typography.semibold }}>{INTRO_TITLE}</Text>
          {introCards(access).map((card, index) => (
            <View key={card.id} testID={`intro-${card.id}`} style={{ gap: tokens.spacing[1] }}>
              <Text style={{ color: colors.foreground, fontWeight: tokens.typography.semibold }}>{`${index + 1}. ${card.title}`}</Text>
              <Text style={{ color: colors.mutedForeground, lineHeight: 21 }}>{card.text}</Text>
            </View>
          ))}
          <Button label="Entendi" testID="intro-dismiss" variant="secondary" onPress={() => void dismiss()} />
        </Card>
      ) : null}
      <Card>
        <Badge label={state.headline} intent={state.tone} />
        {state.help ? <Message text={state.help} /> : null}
        <Button label={hasPending ? TEXTOS.enviarAgora : TEXTOS.atualizarDados} testID="sync-now" variant="secondary" onPress={() => void sync()} loading={syncing} disabled={!online} />
        {!online ? <Message text="Sem internet no momento. Assim que voltar, o envio acontece sozinho." /> : null}
        {message ? <Message text={message} /> : null}
      </Card>
      {rejected.length > 0 ? (
        <Card>
          <Text accessibilityRole="header" style={{ color: colors.destructive, fontSize: tokens.typography.size18, fontWeight: tokens.typography.semibold }}>{state.rejectedLine}</Text>
          {rejected.map((draft) => (
            <Pressable
              key={draft.id}
              accessibilityRole="button"
              accessibilityLabel={`Checklist recusado de ${draft.vehicles[0]?.plate ?? "veículo"}. Toque para ver o motivo.`}
              testID={`rejected-${draft.id}`}
              onPress={() => router.push({ pathname: "/vistoria/[id]/enviado", params: { id: draft.id } })}
              style={{ minHeight: 48, justifyContent: "center" }}
            >
              <Text style={{ color: colors.foreground, fontWeight: tokens.typography.semibold }}>{draft.vehicles[0]?.plate ?? "Veículo"}</Text>
              <Text style={{ color: colors.destructive }}>{`${REJECTION_TITLE}. Toque para ver o motivo.`}</Text>
            </Pressable>
          ))}
        </Card>
      ) : null}
      <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: tokens.typography.size18, fontWeight: tokens.typography.semibold }}>Em andamento</Text>
      {active.length === 0 ? <Message text="Nenhum checklist em andamento. Toque em Novo checklist para começar." /> : null}
      {active.map((draft) => (
        <Card key={draft.id}>
          <Text style={{ color: colors.foreground, fontSize: tokens.typography.size18, fontWeight: tokens.typography.semibold }}>{draft.vehicles[0]?.plate ?? "Veículo"}</Text>
          <Text style={{ color: colors.mutedForeground }}>{draft.templateName} · {contarRespostas(Object.keys(draft.answers).length)}</Text>
          <Button
            label={TEXTOS.continuar}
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
          <DescartarChecklist
            draftId={draft.id}
            plate={draft.vehicles[0]?.plate}
            answered={Object.keys(draft.answers).length}
            onDiscarded={() => { setMessage(DESCARTAR.feito); void refresh(); }}
          />
        </Card>
      ))}
    </Screen>
  );
}
