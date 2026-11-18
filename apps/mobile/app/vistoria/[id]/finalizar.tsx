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
import { inspectionProgress, inspectionSummary, validateInspection } from "../../../src/features/vistoria/validation";
import { useAppStore } from "../../../src/store/app";
import { withPayloadHash } from "../../../src/sync/hash";
import { type InspectionDraft, type OutboxEntry } from "../../../src/types";
import { draftToPayload } from "../../../src/features/vistoria/payload";
import { permissionCopy, type PermissionCopy } from "../../../src/features/permissoes/mensagens";
import { Button, Card, Header, Message, OfflineBanner, PermissionNotice, Screen } from "../../../src/ui/components";
import { contarFotos, formatDateTime, plural, TEXTOS } from "../../../src/ui/textos";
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
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => {
        throw new ShownError("Não conseguimos pegar a sua localização. Ative o GPS do celular e tente de novo.");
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
  const progress = inspectionProgress(draft);
  const summary = inspectionSummary(draft);

  // Assinatura do motorista: só quando o formulário a exige (require_final_signature ausente ou true).
  const signatureCard = needsSignature ? (
    <Card>
      <Text accessibilityRole="header" style={{ color: colors.foreground, fontWeight: tokens.typography.semibold }}>Assinatura do condutor</Text>
      <Message text={TEXTOS.assinarComODedo} />
      <View style={{ height: 220, borderColor: colors.input, borderWidth: 1, borderRadius: tokens.light.radius, overflow: "hidden" }}>
        <SignatureCanvas
          ref={signatureRef}
          onOK={(value) => void signed(value)}
          onError={(reason) => setError(reason.message)}
          descriptionText=""
          clearText="Limpar"
          confirmText="Confirmar"
          webStyle={`.m-signature-pad {box-shadow: none; border: none;} .m-signature-pad--body {border: none;} .m-signature-pad--footer .button.clear {display: none;} body,html {background-color: ${colors.card}; color: ${colors.foreground};}`}
          backgroundColor={colors.card}
          penColor={colors.foreground}
          dataURL="image/png"
          style={{ flex: 1 }}
        />
      </View>
      {draft.signature ? <Message text={TEXTOS.assinaturaRegistrada} /> : null}
      <Button
        label={TEXTOS.limparAssinatura}
        variant="secondary"
        onPress={() => {
          signatureRef.current?.clearSignature();
          if (draft) {
            const next = { ...draft, signature: undefined, updatedAt: new Date().toISOString() };
            setDraft(next);
            void saveDraft(next);
          }
        }}
      />
    </Card>
  ) : null;
  const canSubmit = !needsSignature || Boolean(draft.signature);

  if (onePerScreen) {
    return (
      <Screen>
        {!online ? <OfflineBanner /> : null}
        <View style={{ flexDirection: "row", alignItems: "center", gap: tokens.spacing[3] }}>
          <View accessibilityLabel="Progresso: 100%" style={{ flex: 1, height: 8, backgroundColor: colors.primary, borderRadius: tokens.light.radius }} />
          <Text testID="question-progress" style={{ color: colors.mutedForeground, fontWeight: tokens.typography.semibold }}>100%</Text>
        </View>
        <Card>
          <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: tokens.typography.size24, fontWeight: tokens.typography.semibold }}>{FINAL_TITLE}</Text>
          <Text style={{ color: colors.mutedForeground, fontSize: tokens.typography.size16, lineHeight: 24 }}>{FINAL_TEXT}</Text>
        </Card>
        {signatureCard}
        {sending ? <Message text={SENDING_TEXT} /> : null}
        {permissionNote ? <PermissionNotice text={permissionNote.denied} showSettings={permissionNote.showSettings} /> : null}
        {error ? <Message text={error} error /> : null}
        <Message text="Sem internet, o checklist fica guardado e é enviado sozinho." />
        <View style={{ flexDirection: "row", gap: tokens.spacing[2] }}>
          <Button label={TEXTOS.voltar} testID="final-back" variant="secondary" style={{ flex: 1 }} onPress={goBack} disabled={sending} />
          <Button label="Finalizar" testID="submit-inspection" style={{ flex: 2 }} onPress={() => void send()} loading={sending} disabled={!canSubmit} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <Header title="Finalizar checklist" subtitle={`${draft.vehicles.map((vehicle) => vehicle.plate).join(" + ")} · ${progress.answered}/${progress.total} itens`} />
      {!online ? <OfflineBanner /> : null}
      <Card>
        <Text style={{ color: colors.foreground, fontWeight: tokens.typography.semibold }}>Resumo</Text>
        <Text style={{ color: colors.mutedForeground }}>{contarFotos(summary.photos)} · {plural(summary.nonConformities, "não conformidade", "não conformidades")}</Text>
        <Text style={{ color: colors.mutedForeground }}>Início: {formatDateTime(draft.startedAt)}</Text>
      </Card>
      {signatureCard}
      {permissionNote ? <PermissionNotice text={permissionNote.denied} showSettings={permissionNote.showSettings} /> : null}
      {error ? <Message text={error} error /> : null}
      <Button label={online ? "Enviar checklist" : "Guardar e enviar depois"} testID="submit-inspection" onPress={() => void send()} loading={sending} disabled={!canSubmit} />
      {!online ? <Message text="Sem internet, o checklist fica guardado e é enviado sozinho." /> : null}
      <Button label={TEXTOS.voltar} variant="secondary" onPress={() => router.back()} />
    </Screen>
  );
}

function cryptoRandomId(): string {
  return uuidv7();
}
