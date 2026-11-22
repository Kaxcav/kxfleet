import * as Location from "expo-location";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { BackHandler, Text, View } from "react-native";
import SignatureCanvas, { type SignatureViewRef } from "react-native-signature-canvas";
import { v7 as uuidv7 } from "uuid";

import { enqueueInspection, enqueueInspections, getDraft, listVehicles, saveDraft } from "../../../src/db/database";
import { base64ToBytes, sha256Bytes } from "../../../src/lib/binary";
import { stepRoute } from "../../../src/features/vistoria/entry";
import { previousStep } from "../../../src/features/vistoria/flow";
import { splitByPlatesEnabled, usesOnePerScreen } from "../../../src/features/access/appAccess";
import { requiresFinalSignature } from "../../../src/features/vistoria/itemTypes";
import { draftPathAnswers } from "../../../src/features/vistoria/path";
import { checklistsToGenerate } from "../../../src/features/vistoria/splitByPlates";
import { firstQuestionError } from "../../../src/features/vistoria/questionValidation";
import { validateInspection } from "../../../src/features/vistoria/validation";
import { useAppStore } from "../../../src/store/app";
import { withPayloadHash } from "../../../src/sync/hash";
import { type InspectionDraft, type OutboxEntry } from "../../../src/types";
import { draftToPayload } from "../../../src/features/vistoria/payload";
import { LOCALIZACAO_INDISPONIVEL, posicaoAtualOuUltima } from "../../../src/features/vistoria/posicao";
import { fontesDePosicaoDoAparelho } from "../../../src/features/vistoria/posicaoExpo";
import { permissionCopy, type PermissionCopy } from "../../../src/features/permissoes/mensagens";
import { finishSummary, sendOutcome } from "../../../src/features/vistoria/progresso";
import { ActionBar, Button, Card, Header, ListItem, Message, OfflineBanner, PermissionNotice, ProgressBar, Screen, Section } from "../../../src/ui/components";
import { formatDateTime, TEXTOS } from "../../../src/ui/textos";
import { tokens, useColors } from "../../../src/ui/theme";

// Textos da tela final sintética (plataforma anterior), usados quando settings.presentation = one_per_screen.
const FINAL_TITLE = "Formulário Finalizado";
const FINAL_TEXT = "Para confirmar, finalize e envie o formulário abaixo.\nSe deseja alterar alguma resposta, clique em voltar.";
const SENDING_TEXT = "O formulário está sendo enviado...";

/** Erro já escrito para o usuário (validação, localização): aparece como está. Qualquer outro vira a frase genérica. */
class ShownError extends Error {}

export default function FinishScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colors = useColors();
  const online = useAppStore((state) => state.online);
  const access = useAppStore((state) => state.access);
  const signatureRef = useRef<SignatureViewRef>(null);
  const [draft, setDraft] = useState<InspectionDraft>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [signatureEmpty, setSignatureEmpty] = useState(false);
  const [permissionNote, setPermissionNote] = useState<PermissionCopy>();

  useFocusEffect(useCallback(() => {
    void getDraft(id).then(setDraft);
  }, [id]));

  // Fluxo efetivo: one_per_screen só vale com a chave app.uma_questao_por_tela ligada.
  const onePerScreen = draft ? usesOnePerScreen(draft.schema, access) : false;
  const needsSignature = draft ? requiresFinalSignature(draft.schema) : true;

  /** `Voltar` na tela final: última questão do caminho (fluxo por questão) ou a tela anterior. */
  const goBack = useCallback(() => {
    if (draft && usesOnePerScreen(draft.schema, access)) {
      const previous = previousStep(draft.schema, draftPathAnswers(draft.answers), { kind: "final" });
      if (previous) {
        router.replace(stepRoute(draft.id, previous));
        return;
      }
    }
    router.back();
  }, [draft, router, access]);

  // No fluxo por questão o botão voltar do aparelho é o `Voltar` da tela final.
  useFocusEffect(useCallback(() => {
    if (!draft || !usesOnePerScreen(draft.schema, access)) return undefined;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      goBack();
      return true;
    });
    return () => subscription.remove();
  }, [draft, goBack, access]));

  const signed = async (value: string) => {
    if (!draft) return;
    try {
      const uri = value.startsWith("data:") ? value : `data:image/png;base64,${value}`;
      const bytes = base64ToBytes(uri);
      if (bytes.byteLength > 2 * 1024 * 1024) throw new Error("A assinatura ficou grande demais (limite de 2 MB). Limpe e assine de novo.");
      const next: InspectionDraft = {
        ...draft,
        signature: {
          id: cryptoRandomId(),
          uri,
          bytes: bytes.byteLength,
          sha256: await sha256Bytes(bytes),
          contentType: "image/png",
        },
        updatedAt: new Date().toISOString(),
      };
      setDraft(next);
      await saveDraft(next);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível guardar a assinatura. Tente assinar de novo.");
    }
  };

  const send = async () => {
    if (!draft) return;
    setSending(true);
    setError("");
    setPermissionNote(undefined);
    try {
      if (usesOnePerScreen(draft.schema, access)) {
        // Questão inválida: reabre a questão com o aviso no topo (textos da plataforma anterior).
        const invalid = firstQuestionError(draft, new Date(), access);
        if (invalid) {
          router.replace({ pathname: "/vistoria/[id]/questao/[code]", params: { id: draft.id, code: invalid.code, aviso: invalid.message } });
          return;
        }
      }
      const validation = validateInspection(draft, new Date(), access);
      if (validation) throw new ShownError(validation);
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setPermissionNote(permissionCopy("localizacao", { granted: false, canAskAgain: permission.canAskAgain }));
        return;
      }
      const position = await posicaoAtualOuUltima(fontesDePosicaoDoAparelho).catch(() => {
        throw new ShownError(LOCALIZACAO_INDISPONIVEL);
      });
      const completedAt = new Date().toISOString();
      const completed: InspectionDraft = {
        ...draft,
        completedAt,
        geoEnd: { lat: position.coords.latitude, lng: position.coords.longitude },
        status: "completed",
        updatedAt: completedAt,
      };
      // settings.split_by_plates: um checklist por placa conhecida; sem a opção (ou com 0/1 placa) é só o original.
      // Chave app.replicar_por_placa desligada: um único checklist.
      const known = splitByPlatesEnabled(completed.schema, access) ? await listVehicles() : [];
      const generated = checklistsToGenerate(completed, known, cryptoRandomId, access);
      const entries = await Promise.all(generated.map(async (item): Promise<{ draft: InspectionDraft; entry: OutboxEntry }> => ({
        draft: item,
        entry: {
          clientId: item.id,
          clientBatchId: "",
          payload: await withPayloadHash(draftToPayload(item)),
          status: "queued",
          attempts: 0,
          nextAttemptAt: 0,
          createdAt: completedAt,
          updatedAt: completedAt,
        },
      })));
      if (entries.length === 1 && entries[0]) await enqueueInspection(entries[0].draft, entries[0].entry);
      else await enqueueInspections(entries);
      router.replace({ pathname: "/vistoria/[id]/enviado", params: { id: completed.id } });
    } catch (reason) {
      setError(reason instanceof ShownError ? reason.message : "Não foi possível guardar o checklist. Tente de novo; suas respostas não foram perdidas.");
    } finally {
      setSending(false);
    }
  };

  if (!draft) return <Screen><Header title="Finalizar checklist" /><Message text={TEXTOS.carregando} /></Screen>;
  const summary = finishSummary(draft);
  const outcome = sendOutcome(online);
  const canSubmit = !needsSignature || Boolean(draft.signature);

  const clearSignature = () => {
    signatureRef.current?.clearSignature();
    setSignatureEmpty(false);
    const next = { ...draft, signature: undefined, updatedAt: new Date().toISOString() };
    setDraft(next);
    void saveDraft(next);
  };

  // Assinatura do motorista: só quando o formulário a exige (require_final_signature ausente ou true).
  const signatureSection = needsSignature ? (
    <Section title="Assinatura do condutor" subtitle={TEXTOS.assinarComODedo}>
      <View style={{ height: 260, borderColor: draft.signature ? colors.statusOk : colors.input, borderWidth: draft.signature ? 2 : 1, borderRadius: tokens.light.radius, overflow: "hidden" }}>
        <SignatureCanvas
          ref={signatureRef}
          onOK={(value) => void signed(value)}
          onEmpty={() => setSignatureEmpty(true)}
          onBegin={() => setSignatureEmpty(false)}
          onError={(reason) => setError(reason.message)}
          descriptionText=""
          webStyle={`.m-signature-pad {box-shadow: none; border: none;} .m-signature-pad--body {border: none;} .m-signature-pad--footer {display: none;} body,html {background-color: ${colors.card}; color: ${colors.foreground};}`}
          backgroundColor={colors.card}
          penColor={colors.foreground}
          dataURL="image/png"
          style={{ flex: 1 }}
        />
      </View>
      {signatureEmpty ? <Message text="Assine na área acima e toque em Confirmar assinatura." error /> : null}
      {draft.signature ? <Message text={TEXTOS.assinaturaRegistrada} /> : null}
      <View style={{ flexDirection: "row", gap: tokens.spacing[2] }}>
        <Button label={TEXTOS.limparAssinatura} testID="clear-final-signature" variant="secondary" icon="refresh" style={{ flex: 1 }} onPress={clearSignature} />
        <Button label={draft.signature ? "Assinar de novo" : "Confirmar assinatura"} testID="confirm-final-signature" variant={draft.signature ? "secondary" : "primary"} icon="checkmark" style={{ flex: 1 }} onPress={() => { setSignatureEmpty(false); signatureRef.current?.readSignature(); }} />
      </View>
    </Section>
  ) : null;

  const footer = (
    <ActionBar
      label={onePerScreen ? TEXTOS.finalizar : outcome.actionLabel}
      icon={online ? "send" : "save-outline"}
      testID="submit-inspection"
      onPress={() => void send()}
      loading={sending}
      disabled={!canSubmit}
      secondary={(
        <>
          {sending ? <Message text={onePerScreen ? SENDING_TEXT : "Guardando o checklist…"} /> : null}
          {permissionNote ? <PermissionNotice text={permissionNote.denied} showSettings={permissionNote.showSettings} /> : null}
          {error ? <Message text={error} error /> : null}
          {!sending && !error && !canSubmit ? <Message text="Assine acima para poder enviar." /> : null}
          {!sending && !error && canSubmit ? <Message text={outcome.note} /> : null}
          <Button label={TEXTOS.voltar} testID={onePerScreen ? "final-back" : "final-back-button"} variant="ghost" icon="arrow-back" onPress={goBack} disabled={sending} />
        </>
      )}
    />
  );

  if (onePerScreen) {
    return (
      <Screen footer={footer}>
        {!online ? <OfflineBanner /> : null}
        <ProgressBar percent={100} label="Última etapa" showPercent progressTextTestID="question-progress" />
        <Card>
          <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: tokens.typography.size24, fontWeight: tokens.typography.semibold }}>{FINAL_TITLE}</Text>
          <Text style={{ color: colors.mutedForeground, fontSize: tokens.typography.size16, lineHeight: 24 }}>{FINAL_TEXT}</Text>
        </Card>
        {signatureSection}
      </Screen>
    );
  }

  return (
    <Screen footer={footer}>
      <Header title="Finalizar checklist" subtitle={draft.vehicles.map((vehicle) => vehicle.plate).join(" + ")} />
      {!online ? <OfflineBanner /> : null}
      <Section title="Resumo" subtitle={`Início: ${formatDateTime(draft.startedAt)}`}>
        <ListItem
          testID="summary-answered"
          icon="checkmark-done-outline"
          title={summary.lines[0] ?? ""}
          subtitle={summary.missing > 0 ? `Ainda falta responder ${summary.missing === 1 ? "1 item" : `${summary.missing} itens`}. Volte e complete antes de enviar.` : "Tudo respondido."}
          status={summary.missing > 0 ? "warn" : "ok"}
          statusLabel={summary.missing > 0 ? "Falta" : "Completo"}
        />
        <ListItem
          testID="summary-nok"
          icon="close-circle-outline"
          title={summary.lines[1] ?? ""}
          subtitle={summary.nonConformities > 0 ? "Itens com problema, com a observação e a foto pedidas." : "Nenhum problema encontrado."}
          status={summary.nonConformities > 0 ? "warn" : "ok"}
          statusLabel={summary.nonConformities > 0 ? "Atenção" : "Sem problema"}
        />
        <ListItem testID="summary-photos" icon="camera-outline" title={summary.lines[2] ?? ""} subtitle="As fotos sobem sozinhas quando houver internet." />
      </Section>
      {signatureSection}
    </Screen>
  );
}

function cryptoRandomId(): string {
  return uuidv7();
}
