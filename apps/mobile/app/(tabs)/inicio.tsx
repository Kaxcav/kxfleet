import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";

import { countPending, listDrafts } from "../../src/db/database";
import { continuarRascunhos, esperandoResumo, savedWhenLabel, totalEsperando } from "../../src/features/conta/telas";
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
import { ActionBar, BrandMark, Button, Card, EmptyState, Header, ListItem, Message, OfflineBanner, Screen, Section, StatusChip, TAB_SCREEN_EDGES } from "../../src/ui/components";
import { contarChecklists, contarRespostas, DESCARTAR, TEXTOS } from "../../src/ui/textos";
import { tokens, useColors, useCompanyName } from "../../src/ui/theme";

export default function HomeScreen() {
  const router = useRouter();
  const colors = useColors();
  const company = useCompanyName();
  const online = useAppStore((state) => state.online);
  const queue = useAppStore((state) => state.queue);
  const setQueue = useAppStore((state) => state.setQueue);
  const syncing = useAppStore((state) => state.syncing);
  const setSyncing = useAppStore((state) => state.setSyncing);
  const session = useAppStore((state) => state.session);
  const access = useAppStore((state) => state.access);
  const [drafts, setDrafts] = useState<InspectionDraft[]>([]);
  const [message, setMessage] = useState("");
  const [messageFailed, setMessageFailed] = useState(false);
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

  // "Enviar agora" (há fila) manda a fila e só busca o que mudou; "Atualizar dados" (nada na fila)
  // é pedido da pessoa: baixa a referência inteira, como o botão de mesmo nome da tela do veículo.
  const sync = async (sendOnly: boolean) => {
    setMessage("");
    setMessageFailed(false);
    setSyncing(true);
    let failed = false;
    try {
      await synchronize(online, sendOnly ? "delta" : true);
    } catch {
      failed = true;
    } finally {
      setSyncing(false);
    }
    const pending = await refresh();
    setMessageFailed(failed);
    if (failed) setMessage(TEXTOS.falhaAoEnviar);
    else if (pending.checklists > 0) setMessage(`${contarChecklists(pending.checklists)} ${pending.checklists === 1 ? "continua" : "continuam"} esperando internet.`);
    else setMessage(TEXTOS.atualizadoComSucesso);
  };

  const dismiss = async () => {
    if (userId) await dismissIntro(metaStore, userId);
    setShowIntro(false);
  };

  const active = continuarRascunhos(drafts);
  const rejected = drafts.filter(needsCorrection);
  const state = describeSend({ waiting: queue.checklists, photos: queue.photos, rejected: rejected.length, syncing, online });
  const hasPending = state.kind === "waiting" || state.kind === "photos" || state.kind === "sending";
  const total = totalEsperando(queue);
  const firstName = session?.user.name.split(" ")[0] ?? "colega";
  const stateTone = state.kind === "sending" ? "live" : state.kind === "waiting" || state.kind === "photos" ? (online ? "pending" : "warn") : state.kind === "rejected" ? "fail" : "ok";

  return (
    <Screen
      edges={TAB_SCREEN_EDGES}
      footer={(
        <ActionBar
          label={TEXTOS.novoChecklist}
          testID="start-inspection"
          icon="add-circle-outline"
          onPress={() => router.push("/vistoria/veiculo")}
        />
      )}
    >
      <Header
        eyebrow={company}
        title={`Olá, ${firstName}`}
        subtitle="Seus checklists ficam salvos neste aparelho até serem enviados."
        leading={<BrandMark size={44} />}
      />
      {!online ? <OfflineBanner /> : null}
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
      <Section title="Esperando para enviar" testID="inicio-envio">
        <Card>
          <View style={{ flexDirection: "row", alignItems: "center", gap: tokens.spacing[3] }}>
            <Text
              accessibilityLabel={`${total} esperando para enviar`}
              style={{ color: colors.foreground, fontSize: tokens.typography.size40, fontWeight: tokens.typography.semibold, fontVariant: ["tabular-nums"], minWidth: 44 }}
            >
              {total}
            </Text>
            <View style={{ flex: 1, gap: tokens.spacing[1] }}>
              <StatusChip status={stateTone} label={state.headline} />
              {total > 0 ? <Text style={{ color: colors.mutedForeground, fontSize: tokens.typography.size14 }}>{esperandoResumo(queue)}</Text> : null}
            </View>
          </View>
          {state.help ? <Message text={state.help} /> : null}
          {!online ? <Message text="Sem internet no momento. Assim que voltar, o envio acontece sozinho." /> : null}
          {message ? <Message text={message} error={messageFailed} /> : null}
          <Button label={hasPending ? TEXTOS.enviarAgora : TEXTOS.atualizarDados} testID="sync-now" variant="secondary" icon="sync-outline" onPress={() => void sync(hasPending)} loading={syncing} disabled={!online} />
        </Card>
      </Section>
      {rejected.length > 0 ? (
        <Section title={state.rejectedLine ?? REJECTION_TITLE}>
          {rejected.map((draft) => (
            <ListItem
              key={draft.id}
              testID={`rejected-${draft.id}`}
              icon="close-circle-outline"
              title={draft.vehicles[0]?.plate ?? "Veículo"}
              tabularTitle
              subtitle={`${REJECTION_TITLE}. Toque para ver o motivo.`}
              status="fail"
              statusLabel="Recusado"
              accessibilityLabel={`Checklist recusado de ${draft.vehicles[0]?.plate ?? "veículo"}. Toque para ver o motivo.`}
              onPress={() => router.push({ pathname: "/vistoria/[id]/enviado", params: { id: draft.id } })}
            />
          ))}
        </Section>
      ) : null}
      <Section title="Em andamento" subtitle={active.length > 0 ? "Toque para continuar de onde parou." : undefined}>
        {active.length === 0 ? (
          <EmptyState
            testID="inicio-vazio"
            icon="clipboard-outline"
            title="Nenhum checklist em andamento"
            description="Toque em Novo checklist para começar."
          />
        ) : null}
        {active.map((draft) => (
          <View key={draft.id} style={{ gap: tokens.spacing[1] }}>
            <ListItem
              testID={`continue-${draft.id}`}
              icon="clipboard-outline"
              title={draft.vehicles[0]?.plate ?? "Veículo"}
              tabularTitle
              subtitle={`${draft.templateName} · ${contarRespostas(Object.keys(draft.answers).length)} · salvo ${savedWhenLabel(draft.updatedAt)}`}
              status={draft.status === "completed" ? "ok" : "neutral"}
              statusLabel={draft.status === "completed" ? "Concluído" : "Continuar"}
              accessibilityLabel={`${TEXTOS.continuar} checklist de ${draft.vehicles[0]?.plate ?? "veículo"}`}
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
              onDiscarded={() => { setMessage(DESCARTAR.feito); setMessageFailed(false); void refresh(); }}
            />
          </View>
        ))}
      </Section>
    </Screen>
  );
}
